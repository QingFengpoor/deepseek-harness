/** Multi-root management dialog: reorder, add, and remove a Workspace's roots. */
import { useCallback } from 'react'
import clsx from 'clsx'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import css from './WorkspaceBrowser.module.css'

type Props = Pick<WorkspaceBrowserProps, 't'> & {
  readonly open: boolean
  /** Which root mutation is in flight, or null when idle; closing is refused while one runs. */
  readonly busy: string | null
  /** The native picker is open and unanswered; every escape hatch stays usable. */
  readonly picking: boolean
  readonly target: WorkspaceView | undefined
  readonly pathDraft: string
  readonly error: string | null
  /** Root awaiting removal confirmation. */
  readonly removeTarget: string | null
  /** Root the confirmed removal moves its Sessions to. */
  readonly migrateTarget: string | null
  readonly onClose: () => void
  readonly onMakePrimary: (path: string) => void
  /** Remove one root; `migrateTo` names the root its Sessions move to. */
  readonly onRemoveRoot: (path: string, migrateTo?: string) => void
  readonly onAddRoot: () => void
  readonly onAddPath: () => void
  readonly onPathDraftChange: (draft: string) => void
  readonly onRequestRemove: (path: string | null) => void
  readonly onMigrateChange: (path: string | null) => void
  /** Sessions still living in one root, used to explain what a removal moves. */
  readonly sessionCount: (workspaceId: WorkspaceId, path: string) => number
  readonly workspaceLabel: (path: string) => string
}

/** One root row: its title, path, and the per-root actions. */
function RootRow({ path, index, busy, removable, label, onMakePrimary, onRequestRemove, t }: {
  readonly path: string
  readonly index: number
  readonly busy: boolean
  readonly removable: boolean
  readonly label: string
  readonly onMakePrimary: (path: string) => void
  readonly onRequestRemove: (path: string | null) => void
  readonly t: WorkspaceBrowserProps['t']
}) {
  const makePrimary = useCallback((): void => { onMakePrimary(path) }, [onMakePrimary, path])
  const requestRemove = useCallback((): void => { onRequestRemove(path) }, [onRequestRemove, path])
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
        {index !== 0 && (
          <Button variant="outline" disabled={busy} onClick={makePrimary}>{t('roots.setPrimary')}</Button>
        )}
        {removable && (
          <Button variant="outline" disabled={busy} onClick={requestRemove}>{t('roots.remove')}</Button>
        )}
      </div>
    </div>
  )
}

/** The confirmation block shown under one root's row while its removal is pending. */
function RootRemovalConfirm({ path, targets, affected, busy, migrateTo, onMigrateChange, onCancel, onRemove, t }: {
  readonly path: string
  /** Roots the removed root's Sessions may move to. */
  readonly targets: readonly string[]
  readonly affected: number
  readonly busy: boolean
  readonly migrateTo: string | undefined
  readonly onMigrateChange: (path: string | null) => void
  readonly onCancel: () => void
  readonly onRemove: (path: string, migrateTo?: string) => void
  readonly t: WorkspaceBrowserProps['t']
}) {
  const canMigrate = affected > 0 && migrateTo !== undefined
  const cancel = useCallback((): void => { onCancel() }, [onCancel])
  const migrate = useCallback((): void => {
    if (migrateTo === undefined) return
    onRemove(path, migrateTo)
  }, [migrateTo, onRemove, path])
  const remove = useCallback((): void => { onRemove(path) }, [onRemove, path])
  const changeTarget = useCallback((event: { target: { value: string } }): void => {
    onMigrateChange(event.target.value)
  }, [onMigrateChange])
  return (
    <div className={css.rootConfirm}>
      <span>{affected === 0
        ? t('roots.removeConfirm', { path })
        : t('roots.removeMoveConfirm', { count: affected })}</span>
      {canMigrate && (
        <select
          className={css.renameInput}
          value={migrateTo}
          disabled={busy}
          aria-label={t('roots.removeMoveTarget')}
          onChange={changeTarget}
        >
          {targets.map(candidate => <option key={candidate} value={candidate}>{candidate}</option>)}
        </select>
      )}
      <div className={css.rootConfirmActions}>
        <Button variant="outline" disabled={busy} onClick={cancel}>{t('cancel')}</Button>
        {canMigrate && (
          <Button variant="outline" disabled={busy} onClick={migrate}>{t('roots.migrateAndRemove')}</Button>
        )}
        <Button variant="outline" className={css.deleteAction} disabled={busy} onClick={remove}>
          {affected > 0 ? t('roots.removeKeepSessions') : t('roots.remove')}
        </Button>
      </div>
    </div>
  )
}

/**
 * Render the multi-root management dialog.
 * @param props - the target Workspace, its roots, and the mutations that settle them.
 * @returns the modal element.
 */
export function RootsDialog({
  open, busy, picking, target, pathDraft, error, removeTarget, migrateTarget, onClose,
  onMakePrimary, onRemoveRoot, onAddRoot, onAddPath, onPathDraftChange,
  onRequestRemove, onMigrateChange, sessionCount, workspaceLabel, t,
}: Props) {
  const addDraftPath = useCallback((): void => { onAddPath() }, [onAddPath])
  const addRoot = useCallback((): void => { onAddRoot() }, [onAddRoot])
  const changeDraft = useCallback((event: { target: { value: string } }): void => {
    onPathDraftChange(event.target.value)
  }, [onPathDraftChange])
  const draftKeyDown = useCallback((event: { key: string; preventDefault: () => void }): void => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    addDraftPath()
  }, [addDraftPath])
  const cancelRemoval = useCallback((): void => { onRequestRemove(null) }, [onRequestRemove])
  const busyNow = busy !== null
  const footer = <Button variant="outline" disabled={busyNow} onClick={onClose}>{t('close')}</Button>
  return (
    <Modal
      open={open}
      onClose={onClose}
      closeLabel={t('close')}
      title={t('roots.title')}
      description={t('roots.desc')}
      footer={footer}
    >
      {target !== undefined && (
        <div className={css.roots}>
          {target.paths.map((path, index) => (
            <div key={path}>
              <RootRow
                path={path}
                index={index}
                busy={busyNow}
                removable={target.paths.length > 1}
                label={workspaceLabel(path)}
                onMakePrimary={onMakePrimary}
                onRequestRemove={onRequestRemove}
                t={t}
              />
              {removeTarget === path && (
                <RootRemovalConfirm
                  path={path}
                  targets={target.paths.filter(candidate => candidate !== path)}
                  affected={sessionCount(target.workspaceId, path)}
                  busy={busyNow}
                  migrateTo={migrateTarget ?? target.paths.filter(candidate => candidate !== path)[0]}
                  onMigrateChange={onMigrateChange}
                  onCancel={cancelRemoval}
                  onRemove={onRemoveRoot}
                  t={t}
                />
              )}
            </div>
          ))}
          <div className={css.manualPathRow}>
            <input
              className={clsx(css.renameInput, css.pathInput)}
              value={pathDraft}
              aria-label={t('roots.pathPlaceholder')}
              placeholder={t('roots.pathPlaceholder')}
              disabled={busyNow}
              onChange={changeDraft}
              onKeyDown={draftKeyDown}
            />
            <Button
              variant="outline"
              disabled={busyNow || pathDraft.trim() === ''}
              onClick={addDraftPath}
            >
              {t('roots.addManual')}
            </Button>
          </div>
          <Button variant="outline" disabled={busyNow || picking} onClick={addRoot}>
            {picking ? t('roots.picking') : busy === 'add' ? t('roots.adding') : t('roots.add')}
          </Button>
          {busy !== null && busy !== 'add' && (
            <div className={css.deleteStatus} role="status">{t('roots.removing')}</div>
          )}
          {error !== null && <div className={css.renameError} role="alert">{error}</div>}
        </div>
      )}
    </Modal>
  )
}
