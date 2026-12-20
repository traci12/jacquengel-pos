import { collection, deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { r2 } from './format'

/** Kinds of spending. Ids are stored; keep them stable (the access rules list them). */
export const EXPENSE_CATEGORIES = [
  { id: 'ingredients', label: 'Ingredients', hint: 'Milk, coffee, tea, fruit, meat, rice, sugar' },
  { id: 'supplies', label: 'Supplies & packaging', hint: 'Cups, lids, straws, tissue, cleaning supplies' },
  { id: 'services', label: 'Services & utilities', hint: 'Electricity, water, internet, LPG, repairs' },
  { id: 'loan', label: 'Loan payments', hint: 'Loan or installment payments' },
  { id: 'rent', label: 'Rent', hint: 'Space or equipment rental' },
  { id: 'wages', label: 'Wages', hint: 'Staff pay and helpers' },
  { id: 'equipment', label: 'Equipment', hint: 'Blenders, fridges, utensils, furniture' },
  { id: 'other', label: 'Other', hint: 'Permits, transport, anything else' },
]
export const categoryLabel = (id) => EXPENSE_CATEGORIES.find((c) => c.id === id)?.label || 'Other'

export const PAYMENT_METHODS = ['Cash', 'GCash', 'Bank', 'Other']

/** Adds (no id) or updates an expense. Returns the write promise. */
export function saveExpense({ id, data, session }) {
  const ref = id ? doc(db, 'expenses', id) : doc(collection(db, 'expenses'))
  const clean = {
    day: data.day,
    category: data.category,
    amount: r2(Number(data.amount)),
    note: (data.note || '').trim().slice(0, 200),
    paidTo: (data.paidTo || '').trim().slice(0, 80),
    method: data.method || 'Cash',
    updatedAt: serverTimestamp(),
    updatedBy: session.user.uid,
  }
  if (!id) Object.assign(clean, { createdAt: serverTimestamp(), by: session.user.uid, byName: session.profile.name || session.user.email })
  return id ? setDoc(ref, clean, { merge: true }) : setDoc(ref, clean)
}

export const deleteExpense = (id) => deleteDoc(doc(db, 'expenses', id))
