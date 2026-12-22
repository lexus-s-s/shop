import { t } from '../../language'
export type Category = {
  id: number
  name: string
  slug: string
  parentId: number | null
}

const labels: Record<string, string> = {
  men: 'Men', women: 'Women', 'men-clothing': 'Clothing', 'women-clothing': 'Clothing',
  'men-shoes': 'Shoes', 'women-shoes': 'Shoes', 'men-accessories': 'Accessories', 'women-accessories': 'Accessories',
  'beauty-care': 'Beauty & personal care', transport: 'Transport & sports', beauty: 'Makeup',
  'mens-shirts': 'Men’s shirts', 'mens-shoes': 'Men’s shoes', 'mens-watches': 'Men’s watches',
  'womens-bags': 'Women’s bags', 'womens-dresses': 'Women’s dresses', 'womens-jewellery': 'Women’s jewelry',
  'womens-shoes': 'Women’s shoes', 'womens-watches': 'Women’s watches', vehicle: 'Vehicles', motorcycle: 'Motorcycles',
}

export function categoryLabel(category: Category) {
  const label = category.slug.replaceAll('-', ' ')
  return t(labels[category.slug] ?? label.charAt(0).toUpperCase() + label.slice(1))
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
