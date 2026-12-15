import { collection, doc, getDoc, increment, serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { dayKey, r2, tracksStock } from './format'

/**
 * All writes go through batches (not transactions) so they work offline:
 * the phone applies them locally right away and syncs when back online.
 * The returned `done` promise resolves once the server has the data.
 */

/** Reward cards: every ₱100 paid earns 1 point; 1 point = ₱1 off. */
export const PESOS_PER_POINT = 100

/** Cleans a typed or scanned card code: letters and digits only, uppercase. */
export const cleanRewardCode = (code) => (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/**
 * Card codes look like JN7K-Q4M2-XPAV: "JN" marks a JacqueNgel card, then
 * 9 random characters, and the last character is a check character worked
 * out from the other 11, so a mistyped code is caught right away.
 */
export const REWARD_PREFIX = 'JN'
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const checkChar = (body) => {
  let sum = 0
  for (let i = 0; i < body.length; i++) sum += (CODE_CHARS.indexOf(body[i]) + 1) * (i + 1)
  return CODE_CHARS[sum % CODE_CHARS.length]
}

/** Shows a stored code the way it is printed: JN7K-Q4M2-XPAV. */
export const formatRewardCode = (code) =>
  code && code.length === 12 ? `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}` : code || ''

/** Why a typed code can't be a JacqueNgel card, or '' when it could be. */
export function rewardCodeProblem(code) {
  if (code.length !== 12) return 'Card codes have 12 characters, like JN7K-Q4M2-XPAV.'
  if (!code.startsWith(REWARD_PREFIX)) return 'This is not a JacqueNgel card. Our codes start with JN.'
  if ([...code].some((ch) => !CODE_CHARS.includes(ch)) || checkChar(code.slice(0, 11)) !== code[11])
    return 'This code has a typo. Check each character on the card.'
  return ''
}

/** Reads a card; null when no card with that code was ever generated. */
export async function getRewardCard(code) {
  const snap = await getDoc(doc(db, 'rewards', code))
  return snap.exists() ? { code, ...snap.data() } : null
}

// No 0/O or 1/I, so codes are easy to read off a card.
const randomCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(9))
  const body = REWARD_PREFIX + Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('')
  return body + checkChar(body)
}

/** Makes `count` new, active cards. `existing` is the set of codes already used. */
export async function generateRewardCards({ count, label, existing, session }) {
  const batch = writeBatch(db)
  const codes = []
  while (codes.length < count) {
    const c = randomCode()
    if (existing.has(c) || codes.includes(c)) continue
    codes.push(c)
    batch.set(doc(db, 'rewards', c), {
      code: c,
      label: (label || '').trim().slice(0, 60),
      active: true,
      points: 0,
      carry: 0,
      totalSpent: 0,
      visits: 0,
      createdBy: session.user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  }
  await batch.commit()
  return codes
}

export function setRewardCardActive({ code, active }) {
  const batch = writeBatch(db)
  batch.update(doc(db, 'rewards', code), { active, updatedAt: serverTimestamp() })
  return batch.commit()
}

const who = (session) => ({
  by: session.user.uid,
  byName: session.profile.name || session.user.email,
})

export function createSale({ cart, payment, cashReceived, customer, paidNow, reward, session }) {
  const batch = writeBatch(db)
  const saleRef = doc(collection(db, 'sales'))

  const items = cart.map(({ product, qty }) => ({
    productId: product.id,
    name: product.name,
    category: product.category || 'Others',
    qty,
    price: r2(product.price),
    cost: r2(product.cost || 0),
    ...(tracksStock(product) ? {} : { madeToOrder: true }),
    subtotal: r2(product.price * qty),
  }))
  const gross = r2(items.reduce((s, i) => s + i.subtotal, 0))
  // Points used come off the bill (1 point = ₱1).
  const redeemed = reward ? Math.max(0, Math.min(Math.floor(reward.redeem || 0), reward.card.points || 0, Math.floor(gross))) : 0
  const total = r2(gross - redeemed)
  const costTotal = r2(items.reduce((s, i) => s + i.cost * i.qty, 0))

  let creditAmount = 0
  let customerId = null
  let customerName = null
  let paid = total
  let change = 0

  if (payment === 'utang') {
    paid = Math.min(r2(paidNow || 0), total)
    creditAmount = r2(total - paid)
  } else {
    change = r2((cashReceived || total) - total)
  }

  if (payment === 'utang' && creditAmount > 0) {
    const customerRef = customer.id ? doc(db, 'customers', customer.id) : doc(collection(db, 'customers'))
    customerId = customerRef.id
    customerName = customer.name.trim()
    if (customer.id) {
      batch.update(customerRef, {
        balance: increment(creditAmount),
        updatedAt: serverTimestamp(),
        lastActivity: serverTimestamp(),
      })
    } else {
      batch.set(customerRef, {
        name: customerName,
        nameLower: customerName.toLowerCase(),
        phone: customer.phone || '',
        balance: creditAmount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastActivity: serverTimestamp(),
      })
    }
    batch.set(doc(collection(customerRef, 'ledger')), {
      type: 'credit',
      amount: creditAmount,
      saleId: saleRef.id,
      note: items.map((i) => `${i.qty}× ${i.name}`).join(', ').slice(0, 300),
      ...who(session),
      createdAt: serverTimestamp(),
      clientAt: Date.now(),
    })
  }

  let rewardFields = {}
  if (reward) {
    // Only the cash part earns points; pesos short of ₱100 carry over.
    const carryBefore = r2(reward.card.carry || 0)
    const pool = r2(carryBefore + total)
    const earned = Math.floor(pool / PESOS_PER_POINT)
    const carryAfter = r2(pool - earned * PESOS_PER_POINT)
    const pointsAfter = (reward.card.points || 0) - redeemed + earned
    const cardRef = doc(db, 'rewards', reward.card.code)
    batch.update(cardRef, {
      points: increment(earned - redeemed),
      carry: carryAfter,
      totalSpent: increment(total),
      visits: increment(1),
      updatedAt: serverTimestamp(),
    })
    batch.set(doc(collection(cardRef, 'history')), {
      type: 'sale',
      saleId: saleRef.id,
      spent: total,
      earned,
      redeemed,
      carryBefore,
      carryAfter,
      pointsAfter,
      ...who(session),
      createdAt: serverTimestamp(),
      clientAt: Date.now(),
    })
    rewardFields = {
      rewardCode: reward.card.code,
      rewardEarned: earned,
      rewardRedeemed: redeemed,
      rewardCarryBefore: carryBefore,
      rewardCarryAfter: carryAfter,
      rewardPointsAfter: pointsAfter,
    }
  }

  const sale = {
    items,
    gross,
    ...rewardFields,
    itemCount: items.reduce((s, i) => s + i.qty, 0),
    total,
    costTotal,
    profit: r2(total - costTotal),
    payment,
    cashReceived: payment === 'cash' ? r2(cashReceived || total) : r2(paid),
    change,
    paid: r2(paid),
    creditAmount,
    customerId,
    customerName,
    cashierUid: session.user.uid,
    cashierName: session.profile.name || session.user.email,
    day: dayKey(),
    voided: false,
    createdAt: serverTimestamp(),
    clientAt: Date.now(),
  }
  batch.set(saleRef, sale)

  for (const i of items) {
    if (i.madeToOrder) continue
    batch.update(doc(db, 'products', i.productId), {
      stock: increment(-i.qty),
      updatedAt: serverTimestamp(),
    })
  }

  const done = batch.commit()
  return { saleId: saleRef.id, sale: { ...sale, id: saleRef.id, createdAt: new Date() }, done }
}

export async function voidSale({ sale, productIds, session, reason }) {
  // Read the card first so its points and leftover pesos can be put back.
  const card = sale.rewardCode ? await getRewardCard(sale.rewardCode).catch(() => null) : null
  const batch = writeBatch(db)
  batch.update(doc(db, 'sales', sale.id), {
    voided: true,
    voidReason: reason || '',
    voidedBy: session.user.uid,
    voidedAt: serverTimestamp(),
  })
  for (const i of sale.items) {
    if (!productIds.has(i.productId) || i.madeToOrder) continue
    batch.update(doc(db, 'products', i.productId), {
      stock: increment(i.qty),
      updatedAt: serverTimestamp(),
    })
  }
  if (sale.creditAmount > 0 && sale.customerId) {
    const cRef = doc(db, 'customers', sale.customerId)
    batch.update(cRef, { balance: increment(-sale.creditAmount), updatedAt: serverTimestamp() })
    batch.set(doc(collection(cRef, 'ledger')), {
      type: 'void',
      amount: sale.creditAmount,
      saleId: sale.id,
      note: `Sale voided${reason ? `: ${reason}` : ''}`,
      ...who(session),
      createdAt: serverTimestamp(),
      clientAt: Date.now(),
    })
  }
  if (card) {
    const cardRef = doc(db, 'rewards', sale.rewardCode)
    const earned = sale.rewardEarned || 0
    const redeemed = sale.rewardRedeemed || 0
    // Undo this sale's pesos: take its change in leftover back out, borrowing a point if needed.
    let carry = r2((card.carry || 0) - ((sale.rewardCarryAfter || 0) - (sale.rewardCarryBefore || 0)))
    let pointFix = 0
    while (carry < 0) { carry = r2(carry + PESOS_PER_POINT); pointFix -= 1 }
    while (carry >= PESOS_PER_POINT) { carry = r2(carry - PESOS_PER_POINT); pointFix += 1 }
    batch.update(cardRef, {
      points: increment(redeemed - earned + pointFix),
      carry,
      totalSpent: increment(-(sale.total || 0)),
      updatedAt: serverTimestamp(),
    })
    batch.set(doc(collection(cardRef, 'history')), {
      type: 'void',
      saleId: sale.id,
      earned: -earned,
      redeemed: -redeemed,
      note: `Sale voided${reason ? `: ${reason}` : ''}`,
      ...who(session),
      createdAt: serverTimestamp(),
      clientAt: Date.now(),
    })
  }
  return batch.commit()
}

export function recordPayment({ customer, amount, note, session }) {
  const batch = writeBatch(db)
  const cRef = doc(db, 'customers', customer.id)
  batch.update(cRef, {
    balance: increment(-r2(amount)),
    updatedAt: serverTimestamp(),
    lastActivity: serverTimestamp(),
  })
  batch.set(doc(collection(cRef, 'ledger')), {
    type: 'payment',
    amount: r2(amount),
    note: note || '',
    ...who(session),
    createdAt: serverTimestamp(),
    clientAt: Date.now(),
  })
  return batch.commit()
}

export function saveProduct({ product, data, session }) {
  const batch = writeBatch(db)
  const ref = product?.id ? doc(db, 'products', product.id) : doc(collection(db, 'products'))
  const clean = {
    name: data.name.trim(),
    nameLower: data.name.trim().toLowerCase(),
    category: (data.category || 'Others').trim(),
    price: r2(data.price),
    cost: r2(data.cost),
    lowStock: Number(data.lowStock) || 0,
    barcode: (data.barcode || '').trim(),
    image: data.image || '',
    unit: (data.unit || 'pc').trim(),
    madeToOrder: !!data.madeToOrder,
    updatedAt: serverTimestamp(),
  }
  if (product?.id) {
    batch.update(ref, clean)
  } else {
    const stock = data.madeToOrder ? 0 : Number(data.stock) || 0
    batch.set(ref, { ...clean, stock, createdAt: serverTimestamp() })
    if (stock) {
      batch.set(doc(collection(db, 'stockMoves')), {
        productId: ref.id,
        name: clean.name,
        delta: stock,
        reason: 'initial',
        ...who(session),
        createdAt: serverTimestamp(),
      })
    }
  }
  return batch.commit()
}

/** Adds many products at once (each with the same starting stock). */
export function importProducts({ items, stock, session }) {
  const batch = writeBatch(db)
  const qty = Math.max(0, parseInt(stock, 10) || 0)
  for (const p of items) {
    const ref = doc(collection(db, 'products'))
    batch.set(ref, {
      name: p.name,
      nameLower: p.name.toLowerCase(),
      category: p.category,
      price: r2(p.price),
      cost: r2(p.cost),
      lowStock: p.lowStock,
      unit: p.unit,
      barcode: '',
      madeToOrder: !!p.madeToOrder,
      stock: p.madeToOrder ? 0 : qty,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    if (qty && !p.madeToOrder) {
      batch.set(doc(collection(db, 'stockMoves')), {
        productId: ref.id,
        name: p.name,
        delta: qty,
        reason: 'initial',
        ...who(session),
        createdAt: serverTimestamp(),
      })
    }
  }
  return batch.commit()
}

export function changeStock({ product, delta, reason, newCost, note, session }) {
  const batch = writeBatch(db)
  const update = { stock: increment(delta), updatedAt: serverTimestamp() }
  if (newCost != null && newCost !== '' && !Number.isNaN(Number(newCost))) update.cost = r2(newCost)
  batch.update(doc(db, 'products', product.id), update)
  batch.set(doc(collection(db, 'stockMoves')), {
    productId: product.id,
    name: product.name,
    delta,
    reason,
    note: note || '',
    ...who(session),
    createdAt: serverTimestamp(),
  })
  return batch.commit()
}
