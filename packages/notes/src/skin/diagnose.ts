import type { NoteKind } from '../tokens'
import type { Frame, Input, Layer, Skin } from './schema'
import { NOTE_KINDS } from '../tokens'
import { skinSchema } from './schema'
import { feedbackBindings, slotRegistry } from './slots'
import { animationDrawDepths, MAX_DRAW_DEPTH, validateSkin } from './validate'

export { MAX_DRAW_DEPTH } from './validate'

export type DiagnosticSeverity = 'error' | 'warning' | 'info'

export interface SkinDiagnostic {
  code: string
  severity: DiagnosticSeverity
  message: string
  path?: string
  slot?: string
  animation?: string
}

export type SlotCoverageStatus = 'bound' | 'fallback' | 'missing' | 'optional-unbound'

export interface SlotCoverageEntry {
  slot: string
  kind: NoteKind
  path: string
  required: boolean
  status: SlotCoverageStatus
  animation?: string
  period?: number
  usesImages: boolean
  usesSequence: boolean
  usesCurvedDash: boolean
  drawDepth: number
}

export interface SkinStats {
  frameCount: number
  animationCount: number
  slotCount: number
  boundSlotCount: number
  fallbackSlotCount: number
  missingSlotCount: number
  imagePaths: string[]
  usesImages: boolean
  usesSequences: boolean
  usesCurvedDash: boolean
  maxDrawDepth: number
}

export interface SkinDiagnosis {
  valid: boolean
  skin: Skin | null
  errors: SkinDiagnostic[]
  warnings: SkinDiagnostic[]
  slots: SlotCoverageEntry[]
  stats: SkinStats
}

interface AnimationAnalysis {
  usesImages: boolean
  usesSequence: boolean
  usesCurvedDash: boolean
  usesRingDash: boolean
  usesIsolate: boolean
  usesAddBlend: boolean
  drawDepth: number
}

function emptyStats(): SkinStats {
  return {
    frameCount: 0,
    animationCount: 0,
    slotCount: 0,
    boundSlotCount: 0,
    fallbackSlotCount: 0,
    missingSlotCount: 0,
    imagePaths: [],
    usesImages: false,
    usesSequences: false,
    usesCurvedDash: false,
    maxDrawDepth: 0,
  }
}

function checkBudget(json: unknown): string | null {
  let count = 0
  const seen = new Set<object>()
  const visit = (v: unknown, depth: number): string | null => {
    if (++count > 500_000 || depth > 64)
      return 'document budget exceeded (max 500,000 values or depth 64)'
    if (v && typeof v === 'object') {
      if (seen.has(v))
        return 'cyclic document'
      seen.add(v)
      for (const child of Object.values(v)) {
        const err = visit(child, depth + 1)
        if (err)
          return err
      }
      seen.delete(v)
    }
    return null
  }
  return visit(json, 0)
}

function requiredSlotPaths(kind: NoteKind, slots: Record<string, unknown>): Set<string> {
  const req = new Set(['enter', 'clear:perfect', 'clear:great', 'clear:good', 'clear:bad'])
  if (kind === 'hold' || kind === 'long-hold')
    req.add('body')
  if (kind === 'drag-head' || kind === 'click-drag-head')
    req.add('chainLink')
  const hasHold = ['press', 'loopUnder', 'loopOver', 'progress'].some(p => Object.hasOwn(slots, `${kind}:${p}`))
  if (hasHold) {
    req.add('press')
    req.add('progress')
  }
  return req
}

function isFxSlot(path: string): boolean {
  return path.startsWith('clear:') || path === 'miss' || path.startsWith('feedback:')
}

/** Slots backed by a dedicated additive mesh in PR #110 (`FlatClearFx` + `FlatHoldNoteRenderer`). */
function supportsAdditiveSink(path: string): boolean {
  return isFxSlot(path) || path === 'press' || path === 'loopUnder'
}

/** Slots registered in the schema v2 contract but skipped / never queried by PR #110 renderers. */
function unrenderedSlotReason(kind: NoteKind, path: string): string | null {
  if ((kind === 'hold' || kind === 'long-hold') && path === 'loopOver')
    return `${kind}:loopOver is skipped by the Cytoid PR #110 runtime (no equivalent sink; loopUnder + press draw on the head mesh and progress draws below heads).`
  if (kind === 'click-drag-head' && path === 'active')
    return 'click-drag-head:active is never rendered by the Cytoid PR #110 runtime (only drag-head:active is drawn; click-drag chains use the engine-drawn FlatDragIndicator).'
  return null
}

function collectAnimationInputs(skin: Skin): Map<string, Set<Input>> {
  const result = new Map<string, Set<Input>>()
  const active = new Set<string>()
  const inspectInputs = (value: unknown, out: Set<Input>): void => {
    if (!value || typeof value !== 'object')
      return
    for (const [key, val] of Object.entries(value)) {
      if (key === 'input' && typeof val === 'string')
        out.add(val as Input)
      else
        inspectInputs(val, out)
    }
  }
  const visit = (id: string): Set<Input> => {
    const cached = result.get(id)
    if (cached)
      return cached
    if (active.has(id))
      return new Set()
    const anim = skin.animations[id]
    if (!anim)
      return new Set()
    active.add(id)
    const out = new Set<Input>()
    inspectInputs(anim.tracks, out)
    inspectInputs(anim.properties, out)
    const visitLayer = (layer: Layer): void => {
      inspectInputs(layer.properties, out)
      inspectInputs(layer.when, out)
      if ('animation' in layer.source) {
        inspectInputs(layer.source.sample, out)
        for (const inp of visit(layer.source.animation))
          out.add(inp)
      }
      for (const child of layer.layers ?? [])
        visitLayer(child)
      if (layer.otherwise)
        visitLayer(layer.otherwise)
    }
    if (anim.type === 'layers') {
      for (const layer of anim.layers)
        visitLayer(layer)
    }
    active.delete(id)
    result.set(id, out)
    return out
  }
  for (const id of Object.keys(skin.animations))
    visit(id)
  return result
}

function analyzeFrame(frame: Frame): Omit<AnimationAnalysis, 'usesSequence' | 'drawDepth'> {
  let usesImages = frame.type === 'image'
  let usesCurvedDash = (frame.type === 'arc' || frame.type === 'poly') && !!(frame.dash && frame.dash.length > 0)
  let usesRingDash = false
  let usesIsolate = frame.type === 'group' && !!frame.isolate
  let usesAddBlend = frame.blend === 'add'
  if (frame.type === 'group' && frame.children) {
    for (const child of frame.children) {
      const sub = analyzeFrame(child)
      usesImages ||= sub.usesImages
      usesCurvedDash ||= sub.usesCurvedDash
      usesRingDash ||= sub.usesRingDash
      usesIsolate ||= sub.usesIsolate
      usesAddBlend ||= sub.usesAddBlend
    }
  }
  return { usesImages, usesCurvedDash, usesRingDash, usesIsolate, usesAddBlend }
}

function analyzeAnimations(skin: Skin, drawDepths: Map<string, number>): Map<string, AnimationAnalysis> {
  const cache = new Map<string, AnimationAnalysis>()
  const active = new Set<string>()

  const analyze = (id: string): AnimationAnalysis => {
    const existing = cache.get(id)
    if (existing)
      return existing
    if (active.has(id)) {
      return {
        usesImages: false,
        usesSequence: false,
        usesCurvedDash: false,
        usesRingDash: false,
        usesIsolate: false,
        usesAddBlend: false,
        drawDepth: 0,
      }
    }
    const anim = skin.animations[id]
    if (!anim) {
      return {
        usesImages: false,
        usesSequence: false,
        usesCurvedDash: false,
        usesRingDash: false,
        usesIsolate: false,
        usesAddBlend: false,
        drawDepth: 0,
      }
    }
    active.add(id)
    let usesImages = false
    let usesSequence = anim.type === 'sequence'
    let usesCurvedDash = false
    let usesRingDash = false
    let usesIsolate = !!anim.isolate
    let usesAddBlend = false

    if (anim.type === 'sequence') {
      for (const frameId of anim.frames) {
        const frame = skin.frames[frameId]
        if (!frame)
          continue
        const info = analyzeFrame(frame)
        usesImages ||= info.usesImages
        usesCurvedDash ||= info.usesCurvedDash
        usesRingDash ||= info.usesRingDash
        usesIsolate ||= info.usesIsolate
        usesAddBlend ||= info.usesAddBlend
      }
    }
    else {
      const visitLayer = (layer: Layer): void => {
        if (layer.blend === 'add')
          usesAddBlend = true
        if ('frame' in layer.source) {
          const frame = skin.frames[layer.source.frame]
          if (frame) {
            const info = analyzeFrame(frame)
            usesImages ||= info.usesImages
            usesCurvedDash ||= info.usesCurvedDash
            usesRingDash ||= info.usesRingDash
            usesIsolate ||= info.usesIsolate
            usesAddBlend ||= info.usesAddBlend
            if ((frame.type === 'arc' || frame.type === 'poly') && layer.properties?.dash?.length)
              usesCurvedDash = true
            if (frame.type === 'ring' && layer.properties?.dash?.length)
              usesRingDash = true
            for (const child of layer.layers ?? [])
              visitLayer(child)
          }
        }
        else {
          const sub = analyze(layer.source.animation)
          usesImages ||= sub.usesImages
          usesSequence ||= sub.usesSequence
          usesCurvedDash ||= sub.usesCurvedDash
          usesRingDash ||= sub.usesRingDash
          usesIsolate ||= sub.usesIsolate
          usesAddBlend ||= sub.usesAddBlend
          if (layer.properties?.opacity !== undefined)
            usesIsolate = true
        }
        if (layer.otherwise)
          visitLayer(layer.otherwise)
      }
      for (const layer of anim.layers)
        visitLayer(layer)
    }

    active.delete(id)
    const result: AnimationAnalysis = {
      usesImages,
      usesSequence,
      usesCurvedDash,
      usesRingDash,
      usesIsolate,
      usesAddBlend,
      drawDepth: drawDepths.get(id) ?? 0,
    }
    cache.set(id, result)
    return result
  }

  for (const id of Object.keys(skin.animations))
    analyze(id)
  return cache
}

function collectImagePaths(skin: Skin): string[] {
  const paths = new Set<string>()
  const visit = (frame: Frame): void => {
    if (frame.type === 'image')
      paths.add(frame.src)
    else if (frame.type === 'group')
      frame.children?.forEach(visit)
  }
  Object.values(skin.frames).forEach(visit)
  return [...paths]
}

/**
 * Non-throwing full diagnostic pass for skin authoring and validation UI.
 * Reports all schema issues, semantic errors, slot coverage (with/without fallback),
 * and Cytoid skin standard compliance notices.
 */
export function diagnoseSkin(json: unknown, options: { fallback?: boolean } = {}): SkinDiagnosis {
  const fallback = options.fallback ?? true
  const errors: SkinDiagnostic[] = []
  const warnings: SkinDiagnostic[] = []

  const budgetError = checkBudget(json)
  if (budgetError) {
    return {
      valid: false,
      skin: null,
      errors: [{ code: 'budget', severity: 'error', message: budgetError }],
      warnings,
      slots: [],
      stats: emptyStats(),
    }
  }

  const parsed = skinSchema.safeParse(json)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        code: 'schema',
        severity: 'error',
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })
    }
    return {
      valid: false,
      skin: null,
      errors,
      warnings,
      slots: [],
      stats: emptyStats(),
    }
  }

  const skin = parsed.data
  let animationInputs: Map<string, Set<Input>>
  try {
    animationInputs = validateSkin(skin, { checkDrawDepth: false })
  }
  catch (err) {
    errors.push({
      code: 'semantic',
      severity: 'error',
      message: err instanceof Error ? err.message : String(err),
    })
    animationInputs = collectAnimationInputs(skin)
  }

  // Validate loop-only period constraints across all bound slots.
  for (const [slotName, binding] of Object.entries(skin.slots)) {
    const contract = slotRegistry.get(slotName)
    if (!contract)
      continue
    if (binding.period !== undefined && contract.mode !== 'loop') {
      errors.push({
        code: 'invalid-period',
        severity: 'error',
        slot: slotName,
        message: `${slotName}: period is only valid on loop slots`,
      })
    }
  }

  const drawDepths = animationDrawDepths(skin)
  const analyses = analyzeAnimations(skin, drawDepths)
  const imagePaths = collectImagePaths(skin)
  const slots: SlotCoverageEntry[] = []

  let boundSlotCount = 0
  let fallbackSlotCount = 0
  let missingSlotCount = 0
  let maxDrawDepth = 0
  let anyImages = imagePaths.length > 0
  let anySequences = false
  let anyCurvedDash = false
  let warnedIsolate = false
  let warnedAdd = false

  for (const kind of NOTE_KINDS) {
    const reqPaths = requiredSlotPaths(kind, skin.slots)
    const missingRequired = [...reqPaths].filter(p => !Object.hasOwn(skin.slots, `${kind}:${p}`))
    const kindInherited = missingRequired.length > 0

    if (kindInherited && !fallback) {
      errors.push({
        code: 'missing-required-slots',
        severity: 'error',
        path: `slots.${kind}`,
        message: `${kind}: missing required slots: ${missingRequired.join(', ')}`,
      })
    }

    // Core note slots
    const corePaths: string[] = ['enter', 'clear:perfect', 'clear:great', 'clear:good', 'clear:bad', 'exit', 'miss']
    if (kind === 'drag-head' || kind === 'click-drag-head')
      corePaths.push('active', 'chainLink')
    if (kind === 'hold' || kind === 'long-hold')
      corePaths.push('body', 'press', 'loopUnder', 'loopOver', 'progress')

    for (const path of corePaths) {
      const slotName = `${kind}:${path}`
      const binding = skin.slots[slotName]
      const required = reqPaths.has(path)
      const info = binding ? analyses.get(binding.animation) : undefined
      let status: SlotCoverageStatus
      if (kindInherited) {
        status = fallback ? 'fallback' : (binding ? 'bound' : (required ? 'missing' : 'optional-unbound'))
      }
      else if (binding) {
        status = 'bound'
      }
      else {
        status = required ? 'missing' : 'optional-unbound'
      }

      if (status === 'bound')
        boundSlotCount++
      else if (status === 'fallback')
        fallbackSlotCount++
      else if (status === 'missing')
        missingSlotCount++

      const drawDepth = info?.drawDepth ?? 0
      maxDrawDepth = Math.max(maxDrawDepth, drawDepth)
      if (info?.usesImages)
        anyImages = true
      if (info?.usesSequence)
        anySequences = true
      if (info?.usesCurvedDash)
        anyCurvedDash = true

      slots.push({
        slot: slotName,
        kind,
        path,
        required,
        status,
        animation: binding?.animation,
        period: binding?.period,
        usesImages: info?.usesImages ?? false,
        usesSequence: info?.usesSequence ?? false,
        usesCurvedDash: info?.usesCurvedDash ?? false,
        drawDepth,
      })

      if (binding && info) {
        const unrendered = unrenderedSlotReason(kind, path)
        if (unrendered) {
          warnings.push({
            code: 'unrendered-slot',
            severity: 'warning',
            slot: slotName,
            animation: binding.animation,
            message: unrendered,
          })
        }
        if (kind === 'hold' && path === 'body') {
          const used = animationInputs.get(binding.animation)
          if (used?.has('duration') || used?.has('remaining')) {
            warnings.push({
              code: 'hold-body-duration',
              severity: 'warning',
              slot: slotName,
              animation: binding.animation,
              message: `${slotName}: the Cytoid PR #110 runtime passes HoldDuration = null for hold:body (duration and remaining resolve to 0 in-game; only long-hold:body receives HoldDuration).`,
            })
          }
        }
        if (info.usesCurvedDash) {
          warnings.push({
            code: 'curved-dash',
            severity: 'warning',
            slot: slotName,
            animation: binding.animation,
            message: `${slotName}: dashed arc/poly frames are not supported by the Cytoid skin standard and will render nothing in-game.`,
          })
        }
        if (info.usesRingDash) {
          warnings.push({
            code: 'ring-dash',
            severity: 'warning',
            slot: slotName,
            animation: binding.animation,
            message: `${slotName}: dash on a ring frame is ignored by the Cytoid skin standard and renders solid.`,
          })
        }
        if (info.usesImages && !isFxSlot(path)) {
          warnings.push({
            code: 'image-non-fx',
            severity: 'warning',
            slot: slotName,
            animation: binding.animation,
            message: `${slotName}: the Cytoid skin standard supports image frames on clear/feedback FX slots only; non-FX slots with images render nothing in-game (still previewable in Web Lab).`,
          })
        }
        if (drawDepth > MAX_DRAW_DEPTH) {
          errors.push({
            code: 'draw-depth',
            severity: 'error',
            slot: slotName,
            animation: binding.animation,
            message: `${slotName}: nested group depth (${drawDepth}) exceeds the Cytoid PR #110 painter limit (${MAX_DRAW_DEPTH}) and is rejected at compile time.`,
          })
        }
        if (info.usesIsolate && !warnedIsolate) {
          warnedIsolate = true
          warnings.push({
            code: 'isolate-approx',
            severity: 'info',
            slot: slotName,
            animation: binding.animation,
            message: 'isolate groups are approximated by opacity folding in the Cytoid skin standard; offscreen compositing is not enabled on device.',
          })
        }
        if (info.usesAddBlend) {
          if (!supportsAdditiveSink(path)) {
            warnings.push({
              code: 'blend-add-degraded',
              severity: 'warning',
              slot: slotName,
              animation: binding.animation,
              message: `${slotName}: blend: "add" has no additive sink on this slot in the Cytoid PR #110 runtime and degrades to normal blending in-game.`,
            })
          }
          else if (!warnedAdd) {
            warnedAdd = true
            warnings.push({
              code: 'blend-add',
              severity: 'info',
              slot: slotName,
              animation: binding.animation,
              message: 'blend: "add" layers route to a separate additive mesh in the Cytoid skin standard; layer interleaving with normal layers is not preserved.',
            })
          }
        }
      }
    }

    // Complete kinds without optional exit / hold-holding slots render nothing in PR #110 (no fallback to enter(1)).
    if (!kindInherited) {
      if (!Object.hasOwn(skin.slots, `${kind}:exit`)) {
        warnings.push({
          code: 'unbound-exit',
          severity: 'warning',
          slot: `${kind}:exit`,
          message: `${kind}: no ${kind}:exit slot is bound; the Cytoid PR #110 runtime has no fallback to enter(1) and renders nothing once the note passes the hit time.`,
        })
      }
      if ((kind === 'hold' || kind === 'long-hold') && !Object.hasOwn(skin.slots, `${kind}:press`) && !Object.hasOwn(skin.slots, `${kind}:progress`)) {
        warnings.push({
          code: 'unbound-hold-layers',
          severity: 'warning',
          slot: `${kind}:press`,
          message: `${kind}: ${kind}:press and ${kind}:progress are unbound on a complete hold kind; the Cytoid PR #110 runtime has no fallback and draws neither the head nor the progress ring while holding.`,
        })
      }
    }

    // Drop miss deprecation & Classic-only miss notice
    if (Object.hasOwn(skin.slots, `${kind}:miss`)) {
      if ((kind === 'drop-click' || kind === 'drop-drag') && !Object.hasOwn(skin.slots, `${kind}:exit`)) {
        warnings.push({
          code: 'drop-exit-contract',
          severity: 'warning',
          slot: `${kind}:miss`,
          message: `${kind}: the Cytoid skin standard replaces drop miss clips with ${kind}:exit (0.15s fade while riding past the scanline).`,
        })
      }
      else {
        warnings.push({
          code: 'miss-classic-only',
          severity: 'info',
          slot: `${kind}:miss`,
          animation: skin.slots[`${kind}:miss`]!.animation,
          message: `${kind}:miss is retained for Classic skins; the Cytoid PR #110 Flat runtime owns miss visuals via ${kind}:exit + ${kind}:feedback:judgement:miss and does not play ${kind}:miss.`,
        })
      }
    }

    // Feedback slots per (kind, view)
    const fbBindings = feedbackBindings(kind)
    for (const view of ['judgement', 'timing', 'combined'] as const) {
      const groupBindings = fbBindings.filter(b => b.view === view)
      const missingFb = groupBindings.filter(b => !Object.hasOwn(skin.slots, b.name))
      const fbInherited = kindInherited || missingFb.length > 0

      if (!kindInherited && missingFb.length > 0 && !fallback) {
        errors.push({
          code: 'missing-feedback-slots',
          severity: 'error',
          path: `slots.${kind}.feedback.${view}`,
          message: `${kind}: feedback:${view}: missing required slots: ${missingFb.map(b => b.name).join(', ')}`,
        })
      }

      for (const fb of groupBindings) {
        const binding = skin.slots[fb.name]
        const info = binding ? analyses.get(binding.animation) : undefined
        const status: SlotCoverageStatus = fbInherited
          ? (fallback ? 'fallback' : (binding ? 'bound' : 'missing'))
          : 'bound'

        if (status === 'bound')
          boundSlotCount++
        else if (status === 'fallback')
          fallbackSlotCount++
        else if (status === 'missing')
          missingSlotCount++

        const drawDepth = info?.drawDepth ?? 0
        maxDrawDepth = Math.max(maxDrawDepth, drawDepth)
        if (info?.usesImages)
          anyImages = true
        if (info?.usesSequence)
          anySequences = true
        if (info?.usesCurvedDash)
          anyCurvedDash = true

        slots.push({
          slot: fb.name,
          kind,
          path: fb.name.slice(kind.length + 1),
          required: true,
          status,
          animation: binding?.animation,
          usesImages: info?.usesImages ?? false,
          usesSequence: info?.usesSequence ?? false,
          usesCurvedDash: info?.usesCurvedDash ?? false,
          drawDepth,
        })

        if (binding && info) {
          if (info.usesCurvedDash) {
            warnings.push({
              code: 'curved-dash',
              severity: 'warning',
              slot: fb.name,
              animation: binding.animation,
              message: `${fb.name}: dashed arc/poly frames are not supported by the Cytoid skin standard.`,
            })
          }
          if (info.usesRingDash) {
            warnings.push({
              code: 'ring-dash',
              severity: 'warning',
              slot: fb.name,
              animation: binding.animation,
              message: `${fb.name}: dash on a ring frame is ignored by the Cytoid skin standard and renders solid.`,
            })
          }
          if (drawDepth > MAX_DRAW_DEPTH) {
            errors.push({
              code: 'draw-depth',
              severity: 'error',
              slot: fb.name,
              animation: binding.animation,
              message: `${fb.name}: nested group depth (${drawDepth}) exceeds the Cytoid PR #110 painter limit (${MAX_DRAW_DEPTH}) and is rejected at compile time.`,
            })
          }
          if (info.usesIsolate && !warnedIsolate) {
            warnedIsolate = true
            warnings.push({
              code: 'isolate-approx',
              severity: 'info',
              slot: fb.name,
              animation: binding.animation,
              message: 'isolate groups are approximated by opacity folding in the Cytoid skin standard; offscreen compositing is not enabled on device.',
            })
          }
          if (info.usesAddBlend && !warnedAdd) {
            warnedAdd = true
            warnings.push({
              code: 'blend-add',
              severity: 'info',
              slot: fb.name,
              animation: binding.animation,
              message: 'blend: "add" layers route to a separate additive mesh in the Cytoid skin standard; layer interleaving with normal layers is not preserved.',
            })
          }
        }
      }
    }
  }

  if (skin.meta && typeof skin.meta.palette === 'object' && skin.meta.palette !== null) {
    warnings.push({
      code: 'meta-palette-info',
      severity: 'info',
      path: 'meta.palette',
      message: 'meta.palette is accepted for previewing/presets, while in-game note colors follow player/chart configuration per the Cytoid skin standard.',
    })
  }

  return {
    valid: errors.length === 0,
    skin,
    errors,
    warnings,
    slots,
    stats: {
      frameCount: Object.keys(skin.frames).length,
      animationCount: Object.keys(skin.animations).length,
      slotCount: slots.length,
      boundSlotCount,
      fallbackSlotCount,
      missingSlotCount,
      imagePaths,
      usesImages: anyImages,
      usesSequences: anySequences,
      usesCurvedDash: anyCurvedDash,
      maxDrawDepth,
    },
  }
}
