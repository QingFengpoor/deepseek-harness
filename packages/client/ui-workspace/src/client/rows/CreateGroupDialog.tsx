/** Create-group dialog: name a Workspace and collect the roots it should own. */
import { useCallback } from 'react'
import clsx from 'clsx'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import css from './WorkspaceBrowser.module.css'

type Props = Pick<WorkspaceBrowserProps, 't'> & {
  readonly open: boolean
  /** A real creation is in flight; closing is refused while it runs. */
  readonly busy: boolean
  /** The native picker is open and unanswered; every escape hatch stays usable. */
  readonly picking: boolean
  /** Roots collected so far, in primary-first order. */
  readonly roots: readonly string[]
  readonly title: string
  readonly pathDraft: string
  readonly error: string | null
  readonly onClose: () => void
  readonly onSubmit: () => void
  readonly onTitleChange: (title: string) => void
  readonly onPathDraftChange: (draft: string) => void
  /** Accept a typed path as another root of the group being created. */
  readonly onAddPath: (raw: string) => void
  /** Open the directory picker and append whatever it returns. */
  readonly onAddRoot: () => void
  readonly onRemoveRoot: (path: string) => void
  /** Display title for one root path. */
  readonly workspaceLabel: (path: string) => string
}

/**
 * One collected root, bound to the group it is being removed from.
 * @param props - the root path, its position, and the shared removal callback.
 * @returns the root row with its remove button.
 */
function CreateRootRow({ path, index, busy, label, onRemove, t }: {
  readonly path: string
  readonly index: number
  readonly busy: boolean
  readonly label: string
  readonly onRemove: (path: string) => void
  readonly t: WorkspaceBrowserProps['t']
}) {
  const remove = useCallback((): void => { onRemove(path) }, [onRemove, path])
  return (
    <div className={css.rootRow}>
      <div className={css.rootInfo}>
        <div className={css.rootTitle}>
          <span className={css.rootName}>{label}</span>
          {index === 0 && <span className={css.rootBadge}>{t('roots.primary')}</span>}
        </div>
        <div className={css.rootPath} title={path}>{path}</div>
      </div>
      <div className={css.rootActions}>
        <Button variant="outline" disabled={busy} onClick={remove}>{t('roots.remove')}</Button>
      </div>
    </div>
  )
}

/**
 * Render the create-group dialog.
 * @param props - dialog state, the collected roots, and the mutations that settle it.
 * @returns the modal element.
 */
export function CreateGroupDialog({
  open, busy, picking, roots, title, pathDraft, error, onClose, onSubmit,
  onTitleChange, onPathDraftChange, onAddPath, onAddRoot, onRemoveRoot, workspaceLabel, t,
}: Props) {
  const submit = useCallback((): void => { onSubmit() }, [onSubmit])
  const addRoot = useCallback((): void => { onAddRoot() }, [onAddRoot])
  const addDraftPath = useCallback((): void => { onAddPath(pathDraft) }, [onAddPath, pathDraft])
  const changeTitle = useCallback((event: { target: { value: string } }): void => {
    onTitleChange(event.target.value)
  }, [onTitleChange])
  const changeDraft = useCallback((event: { target: { value: string } }): void => {
    onPathDraftChange(event.target.value)
  }, [onPathDraftChange])
  const draftKeyDown = useCallback((event: { key: string; preventDefault: () => void }): void => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    addDraftPath()
  }, [addDraftPath])
  const footer = (
    <>
      <Button variant="outline" disabled={busy} onClick={onClose}>{t('cancel')}</Button>
      <Button variant="primary" disabled={busy || picking || roots.length === 0} onClick={submit}>
        {t('workspace.createGroup.action')}
      </Button>
    </>
  )
  return (
    <Modal
      open={open}
      onClose={onClose}
      closeLabel={t('close')}
      title={t('workspace.createGroup')}
      description={t('workspace.createGroup.desc')}
      footer={footer}
    >
      <div className={css.roots}>
        <input
          className={css.renameInput}
          value={title}
          aria-label={t('field.workspaceName')}
          placeholder={t('field.workspaceName')}
          disabled={busy}
          onChange={changeTitle}
        />
        {roots.length === 0 && <div className={css.deleteStatus}>{t('workspace.createGroup.empty')}</div>}
        {roots.map((path, index) => (
          <CreateRootRow
            key={path}
            path={path}
            index={index}
            busy={busy}
            label={workspaceLabel(path)}
            onRemove={onRemoveRoot}
            t={t}
          />
        ))}
        <div className={css.manualPathRow}>
          <input
            className={clsx(css.renameInput, css.pathInput)}
            value={pathDraft}
            aria-label={t('roots.pathPlaceholder')}
            placeholder={t('roots.pathPlaceholder')}
            disabled={busy}
            onChange={changeDraft}
            onKeyDown={draftKeyDown}
          />
          <Button
            variant="outline"
            disabled={busy || pathDraft.trim() === ''}
            onClick={addDraftPath}
          >
            {t('roots.addManual')}
          </Button>
        </div>
        <Button variant="outline" disabled={busy || picking} onClick={addRoot}>
          {picking ? t('roots.picking') : busy ? t('roots.adding') : t('roots.add')}
        </Button>
        {error !== null && <div className={css.renameError} role="alert">{error}</div>}
      </div>
    </Modal>
  )
}
