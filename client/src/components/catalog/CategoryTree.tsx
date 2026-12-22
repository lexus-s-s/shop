import { t } from '../../language'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { categoryLabel, type Category, type CategoryIndex } from './categories'
import './CategoryTree.css'

type TreeProps = {
  index: CategoryIndex
  path: Category[]
  onSelect: (id: number | null) => void
  loading: boolean
  failed: boolean
  onRetry: () => void
}

export function CategoryTree({ index, path, onSelect, loading, failed, onRetry }: TreeProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [isOpen, setOpen] = useState(false)
  const [rootId, setRootId] = useState<number | null>(null)
  const roots = index.children.get(null) ?? []
  const root = roots.find(c => c.id === rootId) ?? roots.find(c => index.children.has(c.id))
  const selected = path.at(-1)

  function openMenu() {
    setRootId(path[0]?.id ?? null)
    setOpen(true)
    dialog.current?.showModal()
  }

  function apply(id: number | null) {
    dialog.current?.close()
    onSelect(id)
  }

  function renderChildren(parent: Category) {
    return (
      <ul className="subcategories">
        {index.children.get(parent.id)?.map(child => (
          <li key={child.id}>
            {index.children.has(child.id) ? (
              <details open={path.some(c => c.id === child.id)}
                onPointerEnter={event => {
                  if (event.pointerType === 'mouse') event.currentTarget.open = true
                }}>
                <summary>{categoryLabel(child)}</summary>
                <button className="showGroup" onClick={() => apply(child.id)}>
                  {t("Shop all")} {categoryLabel(child)}
                </button>
                {renderChildren(child)}
              </details>
            ) : (
              <button aria-current={selected?.id === child.id ? 'true' : undefined}
                onClick={() => apply(child.id)}>
                {categoryLabel(child)}
              </button>
            )}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <>
      <button className={selected ? 'categoryTrigger active' : 'categoryTrigger'}
        aria-haspopup="dialog" aria-expanded={isOpen} aria-controls="categoryMenu" onClick={openMenu}>
        <span className="menuBars" aria-hidden="true"/>{t("Catalog")}
      </button>
      {createPortal(
        <dialog ref={dialog} id="categoryMenu" className="categoryMenu" aria-labelledby="categoryTitle"
          onClose={() => setOpen(false)}
          onClick={event => {
            if (event.target === event.currentTarget) dialog.current?.close()
          }}>
          <div className="menuHeader">
            <h2 id="categoryTitle">{t("Categories")}</h2>
            <button className="allProducts" onClick={() => apply(null)}>{t("All products")}</button>
            <button className="menuClose" aria-label={t("Close categories")}
              onClick={() => dialog.current?.close()}>×</button>
          </div>
          {isOpen && <div className="menuBody">
            {failed ? (
              <div role="alert">{t("Could not load categories.")} <button onClick={onRetry}>{t("Try again")}</button></div>
            ) : loading ? (
              <div className="skeleton categoryLoading" role="status" aria-label={t("Loading categories")}>
                <i/><i/><i/><i/>
              </div>
            ) : roots.length === 0 ? (
              <p>{t("No categories yet.")}</p>
            ) : (
              <>
                <ul className="rootCategories">
                  {roots.map(category => {
                    const branch = index.children.has(category.id)
                    return (
                      <li key={category.id}>
                        <button aria-pressed={branch ? root?.id === category.id : undefined}
                          onMouseEnter={() => setRootId(category.id)}
                          aria-current={selected?.id === category.id ? 'true' : undefined}
                          onClick={() => branch ? setRootId(category.id) : apply(category.id)}>
                          {categoryLabel(category)}
                        </button>
                      </li>
                    )
                  })}
                </ul>
                {root && <section className="categoryPanel" key={root.id} aria-label={categoryLabel(root)}>
                  <h3>{categoryLabel(root)}</h3>
                  <button className="showGroup" onClick={() => apply(root.id)}>{t("Shop this category →")}</button>
                  {index.children.has(root.id) && renderChildren(root)}
                </section>}
              </>
            )}
          </div>}
        </dialog>,
        document.body
      )}
    </>
  )
}
