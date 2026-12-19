import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { CustomerCheckout } from './CustomerCheckout'
import { CustomerAccount } from './CustomerAccount'
import type { User } from './customerApi'

import { CategoryTree } from './CategoryTree'
import { categoryLabel, categoryPath, indexCategories, type Category, type CategoryIndex } from './categories'

type Product = { id: number; name: string; description: string; priceCents: number; stock: number; imageUrl: string | null; categoryId: number }
type Page = { items: Product[]; total: number }
type Line = { product: Product; quantity: number }
const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
function buildShowcase(products: Product[], index: CategoryIndex) {
  const sections = new Map<number, Product[]>()
  const bySlug = new Map<string, Product>()
  for (const product of products) {
    const path = categoryPath(index, product.categoryId)
    const root = path[0]
    if (!root) continue
    bySlug.set(path[path.length - 1].slug, product)
    const group = sections.get(root.id)
    if (group) group.push(product)
    else sections.set(root.id, [product])
  }

  // Take one product from each top-level section before repeating a section.
  const items: Product[] = []
  const groups = Array.from(sections.values())
  for (let row = 0; row < Math.max(0, ...groups.map(group => group.length)); row++) {
    for (const group of groups) {
      if (group[row]) items.push(group[row])
    }
  }
  const shortcuts = (index.children.get(null) ?? []).flatMap(category => {
    const products = sections.get(category.id)
    if (!products) return []
    return [{ category, image: products.find(product => product.imageUrl)?.imageUrl }]
  })
  const hero = ['laptops', 'womens-bags', 'mens-shoes'].flatMap(slug => {
    const image = bySlug.get(slug)?.imageUrl
    return image ? [image] : []
  })
  return { items, shortcuts, hero }
}

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/' + path, { signal })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

function Skeleton({ count = 4 }: { count?: number }) {
  return <div role="status" aria-label="Загрузка товаров" className="tiles">{Array.from({ length: count }, (_, i) =>
    <div key={i} className="tile skeleton"><i/><b/><b/></div>)}</div>
}

function useResource<T>(path: string | null) {
  const [result, setResult] = useState<{ path: string; data?: T }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    // StrictMode can clean up this effect before the microtask runs.
    queueMicrotask(async () => {
      if (signal.aborted) return
      try {
        const data = await read<T>(path, signal)
        if (!signal.aborted) setResult({ path, data })
      } catch {
        if (!signal.aborted) setResult({ path })
      }
    })
    return () => controller.abort()
  }, [path, attempt])

  return {
    data: result?.path === path ? result?.data : undefined,
    failed: result?.path === path && result?.data === undefined,
    reload: () => { setResult(undefined); retry(n => n + 1) },
  }
}

function App() {
  const categories = useResource<Category[]>('categories')
  const index = useMemo(() => indexCategories(categories.data ?? []), [categories.data])
  const [selection, setSelection] = useState<number | null | 'home'>('home')
  const [query, search] = useState('')
  const [draft, type] = useState('')
  const [page, paginate] = useState(1)
  const [lines, cart] = useState<Line[]>([])
  const [user, setUser] = useState<User | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [detail, open] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const home = selection === 'home'
  const selectedId = home ? null : selection
  const path = categoryPath(index, selectedId)
  const featured = useResource<{ items: Product[] }>('products/featured')
  const showcase = useMemo(() => buildShowcase(featured.data?.items ?? [], index), [featured.data, index])
  const limit = 16
  const params = new URLSearchParams({ page: String(page), pageSize: String(limit) })
  if (selectedId !== null) params.set('categoryId', String(selectedId))
  if (query) params.set('search', query)
  const catalog = useResource<Page>(home ? null : 'products?' + params)
  const data = home
    ? (featured.data && categories.data && { items: showcase.items, total: showcase.items.length })
    : catalog.data
  const request = home ? (categories.failed ? categories : featured) : catalog
  const { data: item, failed: detailError } = useResource<Product>(
    detail === null ? null : 'products/' + detail
  )
  useEffect(() => {
    if (detail !== null) dialog.current?.showModal()
  }, [detail])

  function select(value: number | null | 'home') {
    setSelection(value)
    paginate(1)
    if (value === 'home') {
      search('')
      type('')
    }
    window.scrollTo(0, 0)
  }

  function add(p: Product, amount = 1) {
    cart(current => {
      const quantity = Math.min(p.stock, Math.max(0, (current.find(l => l.product.id === p.id)?.quantity ?? 0) + amount))
      if (!quantity) return current.filter(l => l.product.id !== p.id)
      if (!current.some(l => l.product.id === p.id)) return [...current, { product: p, quantity }]
      return current.map(l => l.product.id === p.id ? { product: p, quantity } : l)
    })
  }
  function tile(p: Product) {
    return <article className="tile" key={p.id}><button className="product" onClick={() => open(p.id)}>
      {p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy"/>}<strong>{p.name}</strong></button>
      <div className="price"><b>{money(p.priceCents)}</b><button disabled={!p.stock} aria-label={'Добавить в корзину: ' + p.name} onClick={() => add(p)}>＋</button></div></article>
  }
  const count = lines.reduce((n,l) => n + l.quantity, 0)
  const current = path.at(-1)
  const label = current ? categoryLabel(current) : 'Все товары'
  return <div className="layout">
    <aside className="rail"><a className="brand" href="#" onClick={() => select('home')}>Volt<span>Market</span></a>
      <nav aria-label="Каталог">
        <button className={selection === 'home' ? 'active' : ''} onClick={() => select('home')}>⌂　Главная</button>
        <button className={selection === null ? 'active' : ''} onClick={() => select(null)}>▦　Все товары</button>
        <CategoryTree index={index} path={path} onSelect={select}
          loading={!categories.data} failed={categories.failed} onRetry={categories.reload}/>
      </nav>
      <div className="railNote">VOLT / MARKET<br/><strong>Всё для дома<br/>и для себя.</strong></div></aside>
    <header>
      <form onSubmit={e => {
        e.preventDefault()
        search(draft.trim())
        paginate(1)
        if (selection === 'home') setSelection(null)
      }}>
        <input aria-label="Поиск товаров" maxLength={100} type="search"
          placeholder={current ? 'Поиск в категории «' + label + '»' : 'Поиск по всем товарам'}
          value={draft} onChange={e => type(e.target.value)}/>
        <button>Найти</button>
      </form>
      <CustomerAccount user={user} onUser={setUser} open={authOpen} setOpen={setAuthOpen}/>
    </header>
    <main>
      {home && <>
        <section className="hero">
          <div>
            <h1>Всё для жизни<br/>в одном месте</h1>
            <button onClick={() => select(null)}>Весь каталог　→</button>
          </div>
          <div className="heroProducts" aria-hidden="true">
            {showcase.hero.map(image => <img key={image} src={image} alt=""/>)}
          </div>
        </section>
        <div className="quick">
          {showcase.shortcuts.map(({ category, image }) =>
            <button key={category.id} onClick={() => select(category.id)}>
              <span aria-hidden="true">
                {image ? <img src={image} alt=""/> : categoryLabel(category).charAt(0)}
              </span>
              {categoryLabel(category)}
            </button>)}
        </div>
      </>}
      <section className="shelf">
        {current && <div className="catalogPath">
          <button onClick={() => select(null)}>Все товары</button>
          {path.map(c => <span key={c.id}>{c.id === current.id ? label :
            <button onClick={() => select(c.id)}>{categoryLabel(c)}</button>}</span>)}
        </div>}
        <h2>{query ? 'Поиск: «' + query + '»' : home ? 'В центре внимания' : label}
          {!home && data && <span className="resultCount">{data.total}</span>}
        </h2>
        {request.failed ? (
          <p role="alert">Не удалось загрузить каталог. <button onClick={request.reload}>Повторить</button></p>
        ) : !data ? <Skeleton/> : data.total === 0 ? <p>Товары не найдены.</p> : (
          <>
            <div className="tiles">{data.items.slice(0, home ? 8 : limit).map(tile)}</div>
            {home && data.items.length > 8 && <>
              <h2>Ещё в каталоге</h2>
              <div className="tiles">{data.items.slice(8).map(tile)}</div>
            </>}
            {home && <button className="browseAll" onClick={() => select(null)}>Все товары →</button>}
            {!home && data.total > limit && <div className="pages">
              <button disabled={page === 1} onClick={() => { paginate(page - 1); window.scrollTo(0, 0) }}>Назад</button>
              {page} / {Math.ceil(data.total / limit)}
              <button disabled={page * limit >= data.total} onClick={() => { paginate(page + 1); window.scrollTo(0, 0) }}>Далее</button>
            </div>}
          </>
        )}
      </section>
    </main>
    <aside className="side"><section><h2>Корзина <em>{count}</em></h2>{!count && <p className="empty">Пока пусто. Добавьте товар с помощью кнопки «＋».</p>}
      {lines.map(({product:p,quantity:q}) => <div className="line" key={p.id}><img src={p.imageUrl ?? undefined} alt=""/><div><strong>{p.name}</strong><p>{money(p.priceCents)}</p><button aria-label={'Уменьшить: '+p.name} onClick={() => add(p,-1)}>−</button> {q} <button disabled={q>=p.stock} aria-label={'Увеличить: '+p.name} onClick={() => add(p)}>＋</button></div></div>)}
      <div className="sum">Итого <b>{money(lines.reduce((sum,l) => sum+l.quantity*l.product.priceCents,0))}</b></div></section>
      {user ? <CustomerCheckout key={user.id}
        items={lines.map(l => ({ productId: l.product.id, quantity: l.quantity }))}
        onOrdered={submitted => cart(current => current.map(line => {
          const ordered = submitted.find(item => item.productId === line.product.id)
          return { ...line, quantity: line.quantity - (ordered?.quantity ?? 0) }
        }).filter(line => line.quantity > 0))}/>
        : count > 0 && <button className="cartLogin" onClick={() => setAuthOpen(true)}>Войти для оплаты</button>}
      {showcase.items.length > 0 && <section>
        <h2>Другие категории</h2>
        {showcase.items.filter(p => p.categoryId !== selectedId).slice(0, 5).map(p => {
          const category = index.byId.get(p.categoryId)
          return category && <button className="suggest" key={category.id} onClick={() => select(category.id)}>
            <img src={p.imageUrl ?? undefined} alt=""/>{categoryLabel(category)}<span>→</span>
          </button>
        })}
      </section>}
    </aside>
    <footer><b>VoltMarket</b><span>Интернет-магазин</span></footer>
    {detail !== null && <dialog ref={dialog} onClose={() => open(null)}><button className="close" aria-label="Закрыть" onClick={() => dialog.current?.close()}>×</button>{detailError ? <p role="alert">Не удалось открыть карточку товара.</p> : !item ? <Skeleton count={1}/> : <><img className="detailPic" src={item.imageUrl ?? undefined} alt=""/><h2>{item.name}</h2><p>{item.description}</p><p>В наличии: {item.stock}</p><b>{money(item.priceCents)}</b> <button className="primary" disabled={!item.stock} onClick={() => add(item)}>В корзину</button></>}</dialog>}
  </div>
}
export default App
