export type Category = {
  id: number
  name: string
  slug: string
  parentId: number | null
}

const translations: Record<string, string> = {
  beauty: 'Макияж', fragrances: 'Парфюмерия', furniture: 'Мебель',
  groceries: 'Продукты', 'home decoration': 'Декор', 'kitchen accessories': 'Для кухни',
  laptops: 'Ноутбуки', smartphones: 'Смартфоны', tablets: 'Планшеты',
  'mobile accessories': 'Аксессуары', 'skin care': 'Уход за кожей',
  motorcycle: 'Мотоциклы', vehicle: 'Автомобили', 'sports accessories': 'Спортинвентарь',
  sunglasses: 'Солнцезащитные очки', tops: 'Топы', 'mens shirts': 'Рубашки',
  'mens shoes': 'Мужская обувь', 'mens watches': 'Мужские часы',
  'womens dresses': 'Платья', 'womens bags': 'Сумки', 'womens jewellery': 'Украшения',
  'womens shoes': 'Женская обувь', 'womens watches': 'Женские часы',
}

export function categoryLabel(category: Category) {
  return Object.hasOwn(translations, category.name) ? translations[category.name] : category.name
}

export function indexCategories(categories: Category[]) {
  const byId = new Map(categories.map(category => [category.id, category]))
  const children = new Map<number | null, Category[]>()
  for (const category of categories) {
    const parent = category.parentId !== null && byId.has(category.parentId) ? category.parentId : null
    const siblings = children.get(parent)
    if (siblings) siblings.push(category)
    else children.set(parent, [category])
  }
  return { byId, children }
}

export type CategoryIndex = ReturnType<typeof indexCategories>

export function categoryPath(index: CategoryIndex, id: number | null) {
  const path: Category[] = []
  const seen = new Set<number>()
  let current = id === null ? undefined : index.byId.get(id)
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    path.push(current)
    current = current.parentId === null ? undefined : index.byId.get(current.parentId)
  }
  return path.reverse()
}
