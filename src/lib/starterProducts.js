// The JacqueNgel menu (same items and prices as https://jacquengel.web.app/menu).
// Everything is made to order: no stock counting. Costs are unknown, so they start
// at 0; add them in Inventory to see real profit.
// Items sold in several sizes become one menu item per size.
// [category, name, price, unit]
const MENU = [
  ['Classic', 'Iced Café Latte', 70, 'cup'],
  ['Classic', 'Iced Vanilla Latte', 80, 'cup'],
  ['Classic', 'Iced Caramel Latte', 80, 'cup'],
  ['Classic', 'Iced Hazelnut Latte', 80, 'cup'],
  ['Classic', 'Iced Mocha Latte', 80, 'cup'],
  ['Classic', 'Iced Butterscotch Latte', 80, 'cup'],

  ['Milk Tea Latte', 'Matcha Latte', 70, 'cup'],
  ['Milk Tea Latte', 'Thai Latte', 70, 'cup'],
  ['Milk Tea Latte', 'Strawberry Matcha Latte', 80, 'cup'],
  ['Milk Tea Latte', 'Mango Thai Latte', 80, 'cup'],

  ['Fruit Milk', 'Strawberry Milk', 70, 'cup'],
  ['Fruit Milk', 'Blueberry Milk', 70, 'cup'],
  ['Fruit Milk', 'Mango Milk', 70, 'cup'],

  ['Iced Tea', 'Classic Black Tea', 50, 'cup'],
  ['Iced Tea', 'Classic Thai Tea', 50, 'cup'],
  ['Iced Tea', 'Classic Green Tea', 50, 'cup'],
  ['Iced Tea', 'Calamansi Iced Tea', 55, 'cup'],
  ['Iced Tea', 'Honey Calamansi Iced Tea', 60, 'cup'],

  ['Fruit Soda', 'Strawberry Soda 8 oz', 40, 'cup'],
  ['Fruit Soda', 'Strawberry Soda 16 oz', 70, 'cup'],
  ['Fruit Soda', 'Blueberry Soda 8 oz', 40, 'cup'],
  ['Fruit Soda', 'Blueberry Soda 16 oz', 70, 'cup'],
  ['Fruit Soda', 'Mango Soda 8 oz', 40, 'cup'],
  ['Fruit Soda', 'Mango Soda 16 oz', 70, 'cup'],

  ['Main Dish', 'Fried Chicken with Rice', 100, 'order'],
  ['Main Dish', 'Fried Chicken & Salad', 150, 'order'],
  ['Main Dish', 'Fried Porkchop with Rice', 100, 'order'],
  ['Main Dish', 'Fried Porkchop & Salad', 150, 'order'],

  ['Nachos', 'Nachos Overload Small', 75, 'order'],
  ['Nachos', 'Nachos Overload Medium', 100, 'order'],
  ['Nachos', 'Nachos Overload Large', 120, 'order'],

  ['French Fries', 'Fries Regular Small', 30, 'order'],
  ['French Fries', 'Fries Regular Medium', 50, 'order'],
  ['French Fries', 'Fries Regular Large', 75, 'order'],
  ['French Fries', 'Fries Overload Small', 75, 'order'],
  ['French Fries', 'Fries Overload Medium', 100, 'order'],
  ['French Fries', 'Fries Overload Large', 120, 'order'],

  ['Cookies', 'Chocolate Cookies', 35, 'pc'],
  ['Cookies', 'Rolled Oat Cookies', 40, 'pc'],

  ['Cupcakes', 'Banana Carrot Cupcake', 40, 'pc'],

  ['Per Serving', 'Bread Pudding', 60, 'serving'],
  ['Per Serving', 'Lasagna', 150, 'serving'],
]

/** Menu sections, in menu order. Used as category suggestions. */
export const MENU_CATEGORIES = [...new Set(MENU.map(([category]) => category))]

export const STARTER_PRODUCTS = MENU.map(([category, name, price, unit]) => ({
  name,
  category,
  cost: 0,
  price,
  unit,
  lowStock: 0,
  madeToOrder: true,
}))
