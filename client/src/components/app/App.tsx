import { chooseLanguage, language, t } from '../../language'
import { catalogUk } from '../../../../shared/catalog-uk'

import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { Banners } from '../home/Banners'
import { ProductFilters, type Product, type ProductFilter } from '../catalog/ProductFilters'
import { CustomerCheckout } from '../checkout/CustomerCheckout'
import { CustomerAccount } from '../account/CustomerAccount'
import type { User } from '../../customerApi'

import { CategoryTree } from '../catalog/CategoryTree'
import { categoryLabel, categoryPath, indexCategories, type Category, type CategoryIndex } from '../catalog/categories'

function displayName(product: Product, locale = language) {
  return locale === 'uk' ? catalogUk[product.name]?.[0] ?? product.name : product.name
}

function stockStatus(stock: number) {
  if (stock <= 0) return t('Out of stock')
  if (stock <= 25) return t('Almost sold out')
  return t('In stock')
}

type Page = { items: Product[]; total: number }
type Line = { product: Product; quantity: number }
const money = (cents: number) => (cents / 100).toLocaleString(language, { style: 'currency', currency: 'USD' })
function buildShowcase(products: Product[], index: CategoryIndex) {
  const sections = new Map<number, Product[]>()
  for (const product of products) {
    const path = categoryPath(index, product.categoryId)
    const root = path[0]
    if (!root) continue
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
  return { items, shortcuts }
}

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/' + path, { signal })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

function Skeleton({ count = 4 }: { count?: number }) {
  return <div role="status" aria-label={t("Loading products")} className="tiles">{Array.from({ length: count }, (_, i) =>
    <div key={i} className="tile skeleton"><i/><b/><b/></div>)}</div>
}

async function readCategory(path: string, signal: AbortSignal): Promise<Page> {
  const { items, total } = await read<Page>(path, signal)
  for (let page = 2; items.length < total; page++) {
    const next = await read<Page>(path + '&page=' + page, signal)
    if (!next.items.length) break
    items.push(...next.items)
  }
  return { items, total: items.length }
}

function useResource<T>(path: string | null, load: (path: string, signal: AbortSignal) => Promise<T> = read) {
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
        const data = await load(path, signal)
        if (!signal.aborted) setResult({ path, data })
      } catch {
        if (!signal.aborted) setResult({ path })
      }
    })
    return () => controller.abort()
  }, [path, attempt, load])

  return {
    data: result?.path === path ? result?.data : undefined,
    failed: result?.path === path && result?.data === undefined,
    reload: () => { setResult(undefined); retry(n => n + 1) },
  }
}

function App() {
  const [locale, setLocale] = useState(language)
  const categories = useResource<Category[]>('categories')
  const index = useMemo(() => indexCategories(categories.data ?? []), [categories.data])
  const [selection, setSelection] = useState<number | null | 'home'>('home')
  const [query, search] = useState('')
  const [draft, type] = useState('')
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [suggestionQuery, setSuggestionQuery] = useState('')
  const [page, paginate] = useState(1)
  const [filter, setFilter] = useState<ProductFilter | null>(null)
  const [priceOrder, setPriceOrder] = useState('asc')
  const [lines, cart] = useState<Line[]>([])
  const [user, setUser] = useState<User | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [detail, open] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const cartDialog = useRef<HTMLDialogElement>(null)
  const home = selection === 'home'
  const selectedId = home ? null : selection
  const path = categoryPath(index, selectedId)
  const current = path.at(-1)
  const matchingCategories = draft.trim() ? (categories.data ?? []).filter(category =>
    categoryLabel(category).toLocaleLowerCase().includes(draft.trim().toLocaleLowerCase())
  ).slice(0, 5) : []
  useEffect(() => {
    const timer = window.setTimeout(() => setSuggestionQuery(draft.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [draft])
  const suggestionParams = new URLSearchParams({ search: suggestionQuery, pageSize: '6' })
  const suggestions = useResource<Page>(suggestionQuery && suggestionQuery === draft.trim()
    ? 'products?' + suggestionParams : null)
  const leaf = current && !index.children.has(current.id) ? current : undefined
  const featured = useResource<{ items: Product[] }>('products/featured')
  const showcase = useMemo(() => buildShowcase(featured.data?.items ?? [], index), [featured.data, index])
  const suggestedCategories = new Map<number, Product>()
  for (const product of showcase.items) {
    if (product.categoryId !== selectedId && !suggestedCategories.has(product.categoryId)) {
      suggestedCategories.set(product.categoryId, product)
    }
  }
  const limit = 16
  const params = new URLSearchParams({ page: String(page), pageSize: String(limit) })
  if (selectedId !== null) params.set('categoryId', String(selectedId))
  if (query) params.set('search', query)
  const catalog = useResource<Page>(home ? null : leaf
    ? 'products?categoryId=' + leaf.id + '&pageSize=100'
    : 'products?' + params, leaf ? readCategory : read)
  const results = useMemo(() => {
    if (!leaf || !catalog.data) return catalog.data
    const term = query.toLowerCase()
    const matches = catalog.data.items.filter(item =>
      (item.name.toLowerCase().includes(term) || displayName(item, locale).toLowerCase().includes(term)) && (!filter || filter(item)))
    matches.sort((a, b) => priceOrder === 'asc' ? a.priceCents - b.priceCents : b.priceCents - a.priceCents)
    return { items: matches.slice((page - 1) * limit, page * limit), total: matches.length }
  }, [leaf, catalog.data, query, filter, priceOrder, page, locale])
  const data = home
    ? (featured.data && categories.data && { items: showcase.items, total: showcase.items.length })
    : results
  const request = home ? (categories.failed ? categories : featured) : catalog
  const { data: item, failed: detailError } = useResource<Product>(
    detail === null ? null : 'products/' + detail
  )
  useEffect(() => {
    if (detail !== null) dialog.current?.showModal()
  }, [detail])

  function select(value: number | null | 'home') {
    if (value !== selection) setFilter(null)
    setSelection(value)
    paginate(1)
    if (value === 'home') {
      search('')
      type('')
    }
    window.scrollTo(0, 0)
  }

  function selectCategory(category: Category) {
    search('')
    type('')
    setSuggestionsOpen(false)
    select(category.id)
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
      {p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy"/>}<strong>{displayName(p)}</strong></button>
      <div className="price"><b>{money(p.priceCents)}</b><button disabled={!p.stock} aria-label={t('Add to cart: ') + displayName(p)} onClick={() => add(p)}>＋</button></div></article>
  }
  const count = lines.reduce((n,l) => n + l.quantity, 0)
  const label = current ? categoryLabel(current) : t('All products')
  return <div className="layout">
    <header>
      <nav aria-label={t("Store navigation")}>
        <button className="brand" aria-label={t("VoltMarket home")} onClick={() => select('home')}>Volt<span>Market</span></button>
        <CategoryTree index={index} path={path} onSelect={select}
          loading={!categories.data} failed={categories.failed} onRetry={categories.reload}/>
        <form className="search" role="search" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsOpen(false)
        }} onKeyDown={event => {
          if (event.key === 'Escape') setSuggestionsOpen(false)
        }} onSubmit={event => {
          event.preventDefault()
          const category = matchingCategories.find(item =>
            categoryLabel(item).toLocaleLowerCase() === draft.trim().toLocaleLowerCase())
          if (category) {
            selectCategory(category)
            return
          }
          setSuggestionsOpen(false)
          search(draft.trim())
          select(selectedId)
        }}>
          <input aria-label={t("Search products")} maxLength={100} type="search"
            placeholder={current ? t('Search in ') + label : t('Search products')}
            autoComplete="off" aria-expanded={suggestionsOpen && !!draft.trim()}
            aria-controls="search-suggestions"
            value={draft} onFocus={() => setSuggestionsOpen(true)}
            onChange={e => { type(e.target.value); setSuggestionsOpen(true) }}/>
          <button className="searchSubmit" aria-label={t("Search")}/>
          {suggestionsOpen && !!draft.trim() && (matchingCategories.length > 0 || !!suggestions.data?.items.length) &&
            <div id="search-suggestions" className="searchSuggestions">
              {matchingCategories.length > 0 && <div className="searchGroup">{t('Categories')}</div>}
              {matchingCategories.map(category => <button type="button" className="searchSuggestion" key={'category-' + category.id}
                onClick={() => selectCategory(category)}>
                <span className="suggestionCategoryIcon" aria-hidden="true">▦</span>
                <span>{categoryPath(index, category.id).map(categoryLabel).join(' › ')}</span>
              </button>)}
              {!!suggestions.data?.items.length && <div className="searchGroup">{t('Products')}</div>}
              {suggestions.data?.items.map(product => <button type="button" className="searchSuggestion" key={product.id}
                onClick={() => { setSuggestionsOpen(false); open(product.id) }}>
                {product.imageUrl ? <img src={product.imageUrl} alt="" /> : <span className="suggestionImage" aria-hidden="true"/>}
                <span>{displayName(product)}<small>{money(product.priceCents)}</small></span>
              </button>)}
            </div>}
        </form>
        <CustomerAccount user={user} onUser={setUser} open={authOpen} setOpen={setAuthOpen}/>
        <button className="cartShortcut" aria-haspopup="dialog" aria-controls="cart" aria-label={t('Cart · ') + count}
          onClick={() => cartDialog.current?.showModal()}>
          <span className="bag" aria-hidden="true"/><span className="cartLabel">{t("Cart")}</span><b>{count}</b>
        </button>
      </nav>
    </header>
    <main>
      {home && <>
        <Banners categories={categories.data ?? []} onSelect={select}/>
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
      <section className={leaf && catalog.data?.items.length ? 'shelf withFilters' : 'shelf'}>
        {current && <div className="catalogPath">
          <button onClick={() => select(null)}>{t("All products")}</button>
          {path.map(c => <span key={c.id}>{c.id === current.id ? label :
            <button onClick={() => select(c.id)}>{categoryLabel(c)}</button>}</span>)}
        </div>}
        <div className="shelfHeading">
          <h1>{query ? t('Results for “') + query + '”' : home ? t('Featured products') : label}
            {!home && data && <span className="resultCount">{data.total}</span>}
          </h1>
          {home && <button className="browseAll" onClick={() => select(null)}>{t("All products →")}</button>}
        </div>
        {leaf && catalog.data && catalog.data.items.length > 0 &&
          <ProductFilters key={leaf.id} slug={leaf.slug} items={catalog.data.items} onApply={next => {
            setFilter(() => next)
            paginate(1)
            window.scrollTo(0, 0)
          }}/>}
        <div className="productResults">
          {leaf && !!catalog.data?.items.length && <label className="priceSort">
            {t("Sort by")}
            <select value={priceOrder} onChange={event => {
              setPriceOrder(event.target.value)
              paginate(1)
            }}>
              <option value="asc">{t("Price: low to high")}</option>
              <option value="desc">{t("Price: high to low")}</option>
            </select>
          </label>}
          {request.failed ? (
            <p role="alert">{t("Could not load the catalog.")} <button onClick={request.reload}>{t("Try again")}</button></p>
          ) : !data ? <Skeleton/> : data.total === 0 ? <p>{t("No products found.")}</p> : (
            <>
              <div className="tiles">{data.items.slice(0, home ? 8 : limit).map(tile)}</div>
              {home && data.items.length > 8 && <>
                <h2>{t("More to explore")}</h2>
                <div className="tiles">{data.items.slice(8).map(tile)}</div>
              </>}
              {!home && data.total > limit && <div className="pages">
                <button disabled={page === 1} onClick={() => { paginate(page - 1); window.scrollTo(0, 0) }}>{t("Previous")}</button>
                {page} / {Math.ceil(data.total / limit)}
                <button disabled={page * limit >= data.total} onClick={() => { paginate(page + 1); window.scrollTo(0, 0) }}>{t("Next")}</button>
              </div>}
            </>
          )}
        </div>
      </section>
      {suggestedCategories.size > 0 && <section className="suggestions">
        <h2>{t("More categories")}</h2>
        {Array.from(suggestedCategories.values()).slice(0, 5).map(p => {
          const category = index.byId.get(p.categoryId)
          return category && <button className="suggest" key={category.id} onClick={() => select(category.id)}>
            <img src={p.imageUrl ?? undefined} alt="" loading="lazy"/>{categoryLabel(category)}<span>→</span>
          </button>
        })}
      </section>}
    </main>
    <dialog ref={cartDialog} id="cart" aria-labelledby="cartTitle">
      <div className="cartHeading">
        <h2 id="cartTitle">{t("Cart · ")}{count}</h2>
        <button className="close" aria-label={t("Close cart")} onClick={() => cartDialog.current?.close()}>×</button>
      </div>
      {!count && <p className="empty">{t("Your cart is empty. Use the ＋ button to add an item.")}</p>}
      {lines.map(({product:p,quantity:q}) => <div className="line" key={p.id}><img src={p.imageUrl ?? undefined} alt=""/><div><strong>{displayName(p)}</strong><p>{money(p.priceCents)}</p><button aria-label={t('Decrease quantity: ')+displayName(p)} onClick={() => add(p,-1)}>−</button> {q} <button disabled={q>=p.stock} aria-label={t('Increase quantity: ')+displayName(p)} onClick={() => add(p)}>＋</button></div></div>)}
      <div className="sum">{t("Total")} <b>{money(lines.reduce((sum,l) => sum+l.quantity*l.product.priceCents,0))}</b></div>
      {user ? <CustomerCheckout key={user.id}
        items={lines.map(l => ({ productId: l.product.id, quantity: l.quantity }))}
        onOrdered={submitted => cart(current => current.map(line => {
          const ordered = submitted.find(item => item.productId === line.product.id)
          return { ...line, quantity: line.quantity - (ordered?.quantity ?? 0) }
        }).filter(line => line.quantity > 0))}/>
        : count > 0 && <button className="cartLogin" onClick={() => setAuthOpen(true)}>{t("Sign in to check out")}</button>}
    </dialog>
    <footer><b>VoltMarket</b><div className="storeLinks">
      <button lang={locale === 'uk' ? 'en' : 'uk'} onClick={() => {
        const next = locale === 'uk' ? 'en' : 'uk'
        chooseLanguage(next)
        setLocale(next)
      }}>{locale === 'uk' ? 'English' : 'Українська'}</button>
      <a href={locale === 'uk' ? '/contacts.html#uk' : '/contacts.html'}>{t("Contacts")}</a>
      <a href={language === 'uk' ? '/shopping.html#uk' : '/shopping.html'}>{t("Payment, delivery and returns")}</a>
      <a href={language === 'uk' ? '/privacy.html#uk' : '/privacy.html'}>{t("Privacy Policy")}</a>
      <a href={language === 'uk' ? '/terms.html#uk' : '/terms.html'}>{t("Terms of Service")}</a>
    </div></footer>
    {detail !== null && <dialog ref={dialog} onClose={() => open(null)}><button className="close" aria-label={t("Close")} onClick={() => dialog.current?.close()}>×</button>{detailError ? <p role="alert">{t("Could not load product details.")}</p> : !item ? <Skeleton count={1}/> : <><img className="detailPic" src={item.imageUrl ?? undefined} alt=""/><h2>{displayName(item)}</h2><p>{language === 'uk' ? catalogUk[item.name]?.[1] ?? item.description : item.description}</p><p>{stockStatus(item.stock)}</p><b>{money(item.priceCents)}</b> <button className="primary" disabled={!item.stock} onClick={() => add(item)}>{t("Add to cart")}</button></>}</dialog>}
  </div>
}
export default App
