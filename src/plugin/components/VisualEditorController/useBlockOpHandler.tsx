import type { PveBlockOps, PveMessagePayloads, PveOp } from '../../../core'
import type { ClientBlock, Labels } from 'payload'
import type { ReactNode } from 'react'

import { useEffect, useId, useRef, useState } from 'react'

import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { BlockOpHistory } from './useBlockOpHistory'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import { usePveTranslation } from '../../hooks/usePveTranslation'
import {
  BlockSelector,
  BlocksDrawer,
  ConfirmationModal,
  Drawer,
  toast,
  useForm,
  useModal,
} from '../../internal/payload-internals'
import { blockOpErrorKey, planBlockOp, resolveRowIndexById } from '../../utils/blockOps'
import { resolveDataPath } from '../../utils/fieldPaths'
import { collectBlockLabels } from '../../utils/helloPayload'
import { rowIds, snapshotRow } from '../../utils/rowSnapshot'
import { freeJumpLink } from '../../utils/sectionClipboard'
import { sectionTitle, type FormFieldsLike } from '../../utils/sectionNames'
import { Icon } from '../EditorChrome/Icon'

type PendingAdd = {
  anchor?: PveOp['anchor']
  blocks: (ClientBlock | string)[]
  labels: Labels
  opId: string
  path: string
  rowIndex: number
  schemaPath: string
}

type PendingRemove = {
  label: string
  opId: string
  path: string
  rowId?: string
  rowIndex: number
}

// The container field config resolved from the client schema carries more than
// FieldSchemaLike models — pull what BlocksDrawer needs.
type ContainerFieldLike = FieldSchemaLike & {
  blockReferences?: (ClientBlock | string)[]
  labels?: Labels
}

export type BlockOpHandlerOptions = {
  blocksMap: BlocksMapLike
  canSave: boolean
  /** The document being edited, as the picker's way back to it: "Page", "Post". */
  documentName: string
  enabledOps: PveBlockOps
  history: Pick<BlockOpHistory, 'recordInsert' | 'recordMove' | 'recordRemove'>
  /** The full-screen view: the section picker opens in the panel's place. */
  inPanel?: boolean
  /** The plugin's `jumpLinkField`: a duplicated section's jump link name gets `-2`. */
  jumpLinkField?: null | string
  /** A row was added to `containerPath`: the one whose id isn't in `idsBefore` (after Add). */
  onAdded?: (containerPath: string, idsBefore: string[]) => void
  schemaFields: FieldSchemaLike[]
  /** The document's sections, whose rows `jumpLinkField` is a path in. */
  sectionsPath?: null | string
  sendAck: (ack: PveMessagePayloads['op-ack']) => void
}

/** A label as words, in its first language where it is translated. */
const labelWords = (label: unknown): string => {
  if (typeof label === 'string') {
    return label
  }
  const first = label && typeof label === 'object' ? Object.values(label)[0] : undefined
  return typeof first === 'string' ? first : ''
}

/**
 * Block ops: validates an untrusted `op` against form state, applies it as a
 * form row operation and acks it. Add (blocks) and remove go through the
 * native picker / a confirmation first — `dialogs` renders those.
 */
export const useBlockOpHandler = ({
  blocksMap,
  canSave,
  documentName,
  enabledOps,
  history,
  inPanel = false,
  jumpLinkField = null,
  onAdded,
  schemaFields,
  sectionsPath = null,
  sendAck,
}: BlockOpHandlerOptions): { dialogs: ReactNode; handleOp: (op: PveOp) => void } => {
  const { addFieldRow, dispatchFields, getFields, moveFieldRow, removeFieldRow, setModified } = useForm()
  const { closeModal, isModalOpen, openModal } = useModal()
  const uid = useId()
  const { t } = usePveTranslation()
  const blocksDrawerSlug = `pve-blocks-drawer-${uid}`
  const removeConfirmSlug = `pve-remove-row-${uid}`

  const [pendingAdd, setPendingAdd] = useState<null | PendingAdd>(null)
  // Read by handleOp, which runs from a message listener between renders
  const pendingAddRef = useRef(pendingAdd)
  pendingAddRef.current = pendingAdd
  const [pendingRemove, setPendingRemove] = useState<null | PendingRemove>(null)

  const ack = useLatestCallback((opId: string, ok: boolean, error?: string): void => {
    sendAck({ error, ok, opId })
    const reasonKey = ok ? undefined : blockOpErrorKey(error)
    if (reasonKey) {
      toast.error(t('pluginVisualEditor:blockActionFailed', { reason: t(reasonKey) }))
    }
  })

  const handleOp = useLatestCallback((op: PveOp): void => {
    if (!canSave) {
      ack(op.opId, false, 'not-allowed')
      return
    }
    const fields = getFields()
    const plan = planBlockOp({ enabledOps, fields, op })

    switch (plan.type) {
      case 'add': {
        const resolved = resolveDataPath({ blocksMap, fields: schemaFields, path: op.containerPath })
        const container = resolved?.field as ContainerFieldLike | undefined
        if (!container || (container.type !== 'array' && container.type !== 'blocks')) {
          ack(op.opId, false, 'unknown-container')
          return
        }
        if (container.type === 'array') {
          const idsBefore = rowIds(fields, op.containerPath)
          addFieldRow({ path: op.containerPath, rowIndex: plan.rowIndex, schemaPath: resolved!.schemaPath })
          history.recordInsert(op.containerPath, idsBefore)
          ack(op.opId, true)
          onAdded?.(op.containerPath, idsBefore)
          return
        }
        // Blocks: the native picker takes over; the ack is sent when a block
        // is chosen or the drawer is dismissed. A newer add supersedes one
        // still waiting in the open drawer — the latest click wins.
        if (pendingAddRef.current) {
          ack(pendingAddRef.current.opId, false, 'cancelled')
        }
        // The picker gives focus back on closing to whatever had it. From the page that is the page's
        // frame, which would take focus from the new section's first field, so the panel holds it
        // meanwhile
        if (inPanel && document.activeElement instanceof HTMLIFrameElement) {
          document.querySelector<HTMLElement>('[data-pve-panel]')?.focus({ preventScroll: true })
        }
        setPendingAdd({
          anchor: op.anchor,
          blocks: container.blockReferences ?? (container.blocks as unknown as ClientBlock[]) ?? [],
          labels: container.labels ?? { plural: 'Blocks', singular: 'Block' },
          opId: op.opId,
          path: op.containerPath,
          rowIndex: plan.rowIndex,
          schemaPath: resolved!.schemaPath,
        })
        return
      }
      case 'duplicate': {
        const idsBefore = rowIds(fields, op.containerPath)
        dispatchFields({ path: op.containerPath, rowIndex: plan.rowIndex, type: 'DUPLICATE_ROW' })
        // A section's copy lands straight after it, with its jump link name, which the page would
        // then have twice. Rows of a section's own lists keep theirs
        if (jumpLinkField && op.containerPath === sectionsPath) {
          const name = fields[`${op.containerPath}.${plan.rowIndex}.${jumpLinkField}`]?.value
          if (typeof name === 'string' && name) {
            dispatchFields({
              path: `${op.containerPath}.${plan.rowIndex + 1}.${jumpLinkField}`,
              type: 'UPDATE',
              value: freeJumpLink(fields, op.containerPath, jumpLinkField, name),
            })
          }
        }
        setModified(true)
        history.recordInsert(op.containerPath, idsBefore)
        ack(op.opId, true)
        return
      }
      case 'error':
        ack(op.opId, false, plan.error)
        return
      case 'move': {
        const rowId = fields[op.containerPath]?.rows?.[plan.moveFromIndex]?.id
        moveFieldRow({ moveFromIndex: plan.moveFromIndex, moveToIndex: plan.moveToIndex, path: op.containerPath })
        if (rowId) {
          history.recordMove(op.containerPath, rowId, plan.moveFromIndex)
        }
        ack(op.opId, true)
        return
      }
      case 'noop':
        ack(op.opId, true)
        return
      case 'remove': {
        const blockType = fields[op.containerPath]?.rows?.[plan.rowIndex]?.blockType
        const labels = collectBlockLabels(schemaFields, blocksMap)
        setPendingRemove({
          label: (blockType && (labels[blockType] ?? blockType)) || 'block',
          opId: op.opId,
          path: op.containerPath,
          rowId: op.rowId,
          rowIndex: plan.rowIndex,
        })
        return
      }
    }
  })

  useEffect(() => {
    if (pendingAdd) {
      openModal(blocksDrawerSlug)
    }
  }, [pendingAdd, openModal, blocksDrawerSlug])

  // BlocksDrawer has no cancel callback — a drawer that was open and closed
  // with the add still pending was dismissed. Picking a block clears
  // pendingAdd in the same batch as the close, so it never lands here.
  const blocksDrawerOpen = isModalOpen(blocksDrawerSlug)
  const blocksDrawerWasOpenRef = useRef(false)
  useEffect(() => {
    if (blocksDrawerOpen) {
      blocksDrawerWasOpenRef.current = true
      return
    }
    if (blocksDrawerWasOpenRef.current && pendingAdd) {
      ack(pendingAdd.opId, false, 'cancelled')
      setPendingAdd(null)
    }
    blocksDrawerWasOpenRef.current = false
  }, [ack, blocksDrawerOpen, pendingAdd])

  useEffect(() => {
    if (pendingRemove) {
      openModal(removeConfirmSlug)
    }
  }, [pendingRemove, openModal, removeConfirmSlug])

  const confirmRemove = (): void => {
    if (!pendingRemove) {
      return
    }
    // Re-resolve by id — the form may have changed while the modal was open
    const rowIndex = pendingRemove.rowId
      ? resolveRowIndexById(getFields(), pendingRemove.path, pendingRemove.rowId)
      : pendingRemove.rowIndex
    if (rowIndex === null) {
      ack(pendingRemove.opId, false, 'unknown-row')
    } else {
      const snapshot = snapshotRow(getFields(), pendingRemove.path, rowIndex)
      removeFieldRow({ path: pendingRemove.path, rowIndex })
      if (snapshot) {
        history.recordRemove(pendingRemove.path, rowIndex, snapshot)
      }
      ack(pendingRemove.opId, true)
    }
    setPendingRemove(null)
  }

  const cancelRemove = (): void => {
    if (pendingRemove) {
      ack(pendingRemove.opId, false, 'cancelled')
      setPendingRemove(null)
    }
  }

  const drawerAddRow = (rowIndex: number, blockType?: string): void => {
    if (!pendingAdd) {
      return
    }
    const fields = getFields()
    // Re-resolve the anchor: the form may have changed while the drawer was open
    let index = rowIndex
    if (pendingAdd.anchor) {
      const anchorIndex = resolveRowIndexById(fields, pendingAdd.path, pendingAdd.anchor.rowId)
      if (anchorIndex === null) {
        ack(pendingAdd.opId, false, 'unknown-row')
        setPendingAdd(null)
        return
      }
      index = pendingAdd.anchor.side === 'before' ? anchorIndex : anchorIndex + 1
    }
    const idsBefore = rowIds(fields, pendingAdd.path)
    addFieldRow({ blockType, path: pendingAdd.path, rowIndex: index, schemaPath: pendingAdd.schemaPath })
    history.recordInsert(pendingAdd.path, idsBefore)
    ack(pendingAdd.opId, true)
    setPendingAdd(null)
    onAdded?.(pendingAdd.path, idsBefore)
  }

  // Where the new section goes, in words: "After Selected projects"
  const placeOf = (add: PendingAdd): null | string => {
    if (!add.anchor) {
      return null
    }
    const fields = getFields()
    const index = resolveRowIndexById(fields, add.path, add.anchor.rowId)
    if (index === null) {
      return null
    }
    const blockType = fields[add.path]?.rows?.[index]?.blockType
    const name =
      sectionTitle(fields as FormFieldsLike, `${add.path}.${index}`) ??
      (blockType && collectBlockLabels(schemaFields, blocksMap)[blockType]) ??
      blockType
    if (!name) {
      return null
    }
    return t(add.anchor.side === 'after' ? 'pluginVisualEditor:addAfter' : 'pluginVisualEditor:addBefore', {
      name,
    })
  }

  // In the full-screen view, Payload's own picker in the panel's place: its search, groups and
  // cards, under a head like the panel's. Escape or Page goes back without adding.
  const panelPicker = (add: PendingAdd) => {
    const place = placeOf(add)
    return (
      <Drawer
        className="pve-doc-drawer pve-doc-drawer--panel pve-picker"
        Header={null}
        slug={blocksDrawerSlug}
      >
        <header className="pve-doc-drawer__head">
          <nav aria-label={t('pluginVisualEditor:panelCrumb')} className="pve-panel__crumb">
            <Icon name="back" size={14} />
            <button onClick={() => closeModal(blocksDrawerSlug)} type="button">
              {documentName}
            </button>
          </nav>
          <h2 className="pve-panel__title">
            <span>{t('fields:addLabel', { label: labelWords(add.labels.singular) })}</span>
          </h2>
          {place ? <p className="pve-panel__subtitle">{place}</p> : null}
        </header>
        <div className="pve-doc-drawer__body">
          <BlockSelector
            blocks={add.blocks}
            onSelect={(slug) => {
              drawerAddRow(add.rowIndex, slug)
              closeModal(blocksDrawerSlug)
            }}
          />
        </div>
      </Drawer>
    )
  }

  const dialogs = (
    <>
      {pendingAdd && inPanel ? (
        panelPicker(pendingAdd)
      ) : pendingAdd ? (
        <BlocksDrawer
          addRow={drawerAddRow}
          addRowIndex={pendingAdd.rowIndex}
          blocks={pendingAdd.blocks}
          drawerSlug={blocksDrawerSlug}
          labels={pendingAdd.labels}
        />
      ) : null}
      {pendingRemove ? (
        <ConfirmationModal
          body={t('pluginVisualEditor:removeBlockConfirm', { label: pendingRemove.label })}
          confirmLabel={t('general:remove')}
          heading={t('pluginVisualEditor:removeBlock')}
          modalSlug={removeConfirmSlug}
          onCancel={cancelRemove}
          onConfirm={confirmRemove}
        />
      ) : null}
    </>
  )

  return { dialogs, handleOp }
}
