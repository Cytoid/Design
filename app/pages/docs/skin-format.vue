<script setup lang="ts">
import type { StarterTemplateId } from '~/utils/starter-templates'
import { FAMILIES, GRADES, INPUTS, MAX_DRAW_DEPTH, noteTiming, SHADES } from '@cytoid/notes'
import { downloadBlob, importSkinFromZip } from '~/composables/useSkin'
import { buildStarterPackage, STARTER_TEMPLATES } from '~/utils/starter-templates'

definePageMeta({ layout: 'docs' })

useSeoMeta({
  title: 'Skin Format v2',
  description: 'Author Cytoid note skins: the .cytoidskin package, the v2 document schema, design-pixel coordinates, colour tokens, frame sequences, every engine slot, and Cytoid skin standard rules.',
})

const toast = useToast()
const busy = ref<StarterTemplateId | null>(null)

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

async function downloadStarter(id: StarterTemplateId) {
  busy.value = id
  try {
    const { filename, blob } = await buildStarterPackage(id)
    downloadBlob(blob, filename)
    toast.add({
      title: 'Starter kit downloaded',
      description: `${filename} — unzip it, edit skin.json, re-zip and drop it back into the Lab.`,
      color: 'success',
    })
  }
  catch (cause) {
    toast.add({ title: 'Download failed', description: describe(cause), color: 'error' })
  }
  finally {
    busy.value = null
  }
}

async function loadStarter(id: StarterTemplateId) {
  busy.value = id
  try {
    const { blob, filename, document } = await buildStarterPackage(id)
    await importSkinFromZip(blob, filename)
    toast.add({
      title: 'Loaded into the Lab',
      description: `${document.name} is now the active skin — open the notes pages to inspect it.`,
      color: 'success',
    })
  }
  catch (cause) {
    toast.add({ title: 'Load failed', description: describe(cause), color: 'error' })
  }
  finally {
    busy.value = null
  }
}

const t = noteTiming

interface InputRow { name: string, where: string, meaning: string }

const INPUT_ROWS: InputRow[] = [
  { name: 'unit', where: 'any', meaning: 'click-note outer diameter in design px — always 128' },
  { name: 'size', where: 'any', meaning: 'this kind\'s outer diameter: unit × the kind size ratio' },
  { name: 'heading', where: 'any', meaning: 'drag-head chain heading in radians (0 = up, clockwise)' },
  { name: 'R', where: 'any', meaning: 'outer radius, size / 2' },
  { name: 'W', where: 'any', meaning: 'ring stroke for this size: ringStroke × (size / unit)^0.5 — thinner on small notes' },
  { name: 'inner', where: 'any', meaning: 'R − W, the inner edge of the ring' },
  { name: 'ringC', where: 'any', meaning: 'R − W / 2, the ring band centre' },
  { name: 'innerHalf', where: 'any', meaning: 'R − 1.5 W, comfortably inside the ring band' },
  { name: 'hair', where: 'any', meaning: 'hairline stroke width' },
  { name: 'ringW', where: 'any', meaning: 'unscaled ring stroke (unit · ring) — what judgement effects stroke with' },
  { name: 'exitRewindEnd', where: 'exit', meaning: 'enter progress the exit rewind should reach: 1 − duration × rewind / approach' },
  { name: 'bracketR', where: 'hold', meaning: 'R × 1.2 — the press bracket radius' },
  { name: 'bracketW', where: 'hold', meaning: 'hair × 2.6 — bracket stroke' },
  { name: 'holdLanding', where: 'hold', meaning: 'normalised time the brackets land (a time input, usable in `at` / `to`)' },
  { name: 'glyphW', where: 'hold', meaning: 'hair × 1.6 — glyph stroke' },
  { name: 'coreR', where: 'hold', meaning: 'R × 0.6 — the white core radius' },
  { name: 'progressR', where: 'hold', meaning: 'R × 1.34 — progress ring radius' },
  { name: 'progressW', where: 'hold', meaning: 'unit × 0.083 — progress ring stroke' },
  { name: 'flickW', where: 'flick', meaning: 'unscaled ring stroke the flick outlines use' },
  { name: 'rv', where: 'flick', meaning: 'R − 0.7 FW — arrow tip radius' },
  { name: 'flickInner', where: 'flick', meaning: 'rv − 1.1 FW — inner arrow edge' },
  { name: 'coreMax', where: 'flick', meaning: 'rv − FW / cos(π/4) — the largest square core that fits' },
  { name: 'frameOuter', where: 'flick', meaning: 'rv + FW / 2 — outer frame band' },
  { name: 'near', where: 'flick', meaning: 'R × 0.98 + 0.6 FW — the "note is close" threshold' },
  { name: 'nearFar', where: 'flick', meaning: 'near + 0.3 unit' },
  { name: 'approachNear', where: 'flick', meaning: 'near + 0.35 unit' },
  { name: 'arrowSize', where: 'flick', meaning: 'R × 0.62 — arrow length' },
  { name: 'arrowTip', where: 'flick', meaning: '0.3 × arrowSize' },
  { name: 'arrowHalf', where: 'flick', meaning: '0.6 × arrowSize — arrow half width' },
  { name: 'length', where: 'body (hold) / chain link', meaning: 'hold body length, or the source→destination chain distance' },
  { name: 'top', where: 'body (long hold)', meaning: 'distance from the note centre to the top of the play area' },
  { name: 'bottom', where: 'body (long hold)', meaning: 'distance from the note centre to the bottom of the play area' },
  { name: 'appear', where: 'body', meaning: '0..1 fade-in following the head entrance' },
  { name: 'progress', where: 'body', meaning: 'hold progress 0..1' },
  { name: 'elapsed', where: 'body / chain link', meaning: 'seconds since the hit (body) or since the link started growing (chain)' },
  { name: 'remaining', where: 'body', meaning: 'seconds left in the hold (0 in hold:body, which receives no HoldDuration)' },
  { name: 'duration', where: 'body', meaning: 'total hold duration in seconds (0 in hold:body and on offline strips)' },
  { name: 'bodyWidth', where: 'body', meaning: 'unit × 0.284 — the fixed engine body width' },
  { name: 'dashPeriod', where: 'body', meaning: 'fixed dash period in px' },
  { name: 'collapse', where: 'body (long hold)', meaning: 'final 0.6 s window normalised to 0..1 (progress 0.86..1 offline)' },
]

/** Every named input is documented; guard the table against a contract drift. */
const missingInputs = INPUTS.filter(name => !INPUT_ROWS.some(row => row.name === name))

interface SlotRow { slot: string, kinds: string, mode: string, clock: string, notes: string }

const SLOT_ROWS: SlotRow[] = [
  { slot: 'enter', kinds: 'all', mode: 'normalized', clock: `${t.enter} s approach`, notes: 'from the note appearing to the hit; drop notes loop it instead' },
  { slot: 'clear:perfect', kinds: 'all', mode: 'once', clock: `${t.clear.perfect} s`, notes: 'hit effect, grade palette' },
  { slot: 'clear:great', kinds: 'all', mode: 'once', clock: `${t.clear.great} s`, notes: 'hit effect, grade palette' },
  { slot: 'clear:good', kinds: 'all', mode: 'once', clock: `${t.clear.good} s`, notes: 'hit effect, grade palette' },
  { slot: 'clear:bad', kinds: 'all', mode: 'once', clock: `${t.clear.bad} s`, notes: 'hit effect, grade palette' },
  { slot: 'miss', kinds: 'all', mode: 'once', clock: `${t.clear.miss} s`, notes: 'retained for Classic skins; the PR #110 Flat runtime draws miss visuals through exit + feedback:judgement:miss and never plays this clip' },
  { slot: 'exit', kinds: 'all', mode: 'once', clock: `tap ${t.exit.tap.duration} s · hold head ${t.exit.holdHead.duration} s · drag child ${t.exit.dragChild.duration} s · drop ${t.exit.drop.duration} s`, notes: 'unjudged note past the scanline; drops ride past the line by up to `exit.drop.travel` before the fade ends' },
  { slot: 'body', kinds: 'hold, long-hold', mode: 'progress', clock: 'hold progress', notes: 'parametric body; long hold spans top..bottom; hold:body gets no HoldDuration, so duration and remaining read 0' },
  { slot: 'press', kinds: 'hold, long-hold', mode: 'once', clock: `${t.holdPress} s`, notes: 'press-in when the hold starts, drawn on the head mesh' },
  { slot: 'loopUnder', kinds: 'hold, long-hold', mode: 'loop', clock: `${t.holdLoop} s`, notes: 'under the head while holding, on the head mesh' },
  { slot: 'loopOver', kinds: 'hold, long-hold', mode: 'loop', clock: `${t.holdLoop} s`, notes: 'skipped by the PR #110 runtime — there is no sink for it' },
  { slot: 'progress', kinds: 'hold, long-hold', mode: 'progress', clock: 'hold progress', notes: 'progress indicator, drawn below the head' },
  { slot: 'active', kinds: 'drag-head, click-drag-head', mode: 'loop', clock: `${t.activeLoop} s`, notes: 'triggered head sliding along its chain; PR #110 draws drag-head:active only (unbound falls back to enter at p = 1) — click-drag chains use the engine-drawn drag indicator' },
  { slot: 'chainLink', kinds: 'drag-head, click-drag-head', mode: 'loop', clock: `${t.chainLinkLoop} s`, notes: 'periodic template from the source note toward the next node, spanning `length`' },
  { slot: 'feedback:judgement:<grade>', kinds: 'all', mode: 'once', clock: 'the grade\'s clear duration', notes: 'PERFECT / GREAT / GOOD / BAD / MISS text decoration, 5 slots per kind' },
  { slot: 'feedback:timing:<grade>:<timing>', kinds: 'all', mode: 'once', clock: 'the grade\'s clear duration', notes: 'FAST / SLOW only, GREAT / GOOD / BAD × fast / slow — 6 slots per kind' },
  { slot: 'feedback:combined:<grade>:<timing>', kinds: 'all', mode: 'once', clock: 'the grade\'s clear duration', notes: 'judgement text and FAST / SLOW together — 6 slots per kind' },
]

const TEMPLATE_COLORS: Record<StarterTemplateId, string> = {
  'minimal-vector': 'text-sky-300',
  'png-sequence-starter': 'text-violet-300',
  'feedback-style-starter': 'text-emerald-300',
}

const FILES = [
  { path: 'skin.json', note: 'the document, at the archive root or inside a single top-level folder' },
  { path: 'assets/burst/000.png', note: 'any `.png` referenced by a relative `src`, resolved against the skin.json folder' },
  { path: 'README.md', note: 'optional; unknown files are ignored, dotfiles and `__MACOSX` are skipped' },
]
</script>

<template>
  <div>
    <UPageHeader
      title="Skin Format v2"
      description="A note skin is one JSON document plus relative PNGs, packed as a .cytoidskin archive. This guide covers the package, the schema, the coordinate contract, colour tokens, frame sequences and every engine slot — with starter kits that download and load straight into the Lab."
    />

    <UPageBody>
      <div class="space-y-14">
        <!-- ---------------------------------------------------------- quickstart -->
        <section>
          <h2 class="text-lg font-medium text-default">
            Quickstart starter kits
          </h2>
          <p class="mt-2 mb-5 max-w-3xl text-sm text-muted leading-relaxed">
            Three small, complete documents. Each one passes <code class="text-default">parseSkin</code>,
            <code class="text-default">validateSkin</code> and <code class="text-default">diagnoseSkin</code> with zero errors, so anything
            you break afterwards is your own edit. Download the archive to edit offline, or load it into the Lab to preview it immediately.
          </p>
          <div class="grid lg:grid-cols-3 gap-4">
            <article
              v-for="template in STARTER_TEMPLATES"
              :key="template.id"
              class="flex flex-col rounded-xl border border-default bg-elevated overflow-hidden"
            >
              <header class="px-5 pt-5 pb-3">
                <p class="text-[10px] font-semibold tracking-[1.6px] uppercase" :class="TEMPLATE_COLORS[template.id]">
                  {{ template.tagline }}
                </p>
                <h3 class="mt-1 text-[15px] font-medium text-default">
                  {{ template.title }}
                </h3>
                <p class="mt-2 text-xs text-muted leading-relaxed">
                  {{ template.description }}
                </p>
              </header>

              <ul class="px-5 pb-4 space-y-1.5 text-xs text-muted leading-relaxed">
                <li v-for="line in template.highlights" :key="line" class="flex gap-2">
                  <span class="text-dimmed shrink-0">–</span>
                  <span>{{ line }}</span>
                </li>
              </ul>

              <div class="px-5 pb-4">
                <p class="mb-1.5 text-[9px] font-semibold tracking-[1.6px] uppercase text-dimmed">
                  Bound slots
                </p>
                <div class="flex flex-wrap gap-1">
                  <code
                    v-for="slot in template.slots"
                    :key="slot"
                    class="rounded bg-default px-1.5 py-0.5 text-[10px] text-muted"
                  >{{ slot }}</code>
                </div>
              </div>

              <p class="px-5 pb-4 text-[11px] text-dimmed leading-relaxed">
                {{ template.inherits }}
              </p>

              <div class="mt-auto flex flex-wrap gap-2 border-t border-default px-5 py-3.5">
                <UButton
                  size="sm"
                  icon="i-lucide-download"
                  :loading="busy === template.id"
                  @click="downloadStarter(template.id)"
                >
                  Download .cytoidskin
                </UButton>
                <UButton
                  size="sm"
                  variant="soft"
                  color="neutral"
                  icon="i-lucide-flask-conical"
                  :loading="busy === template.id"
                  @click="loadStarter(template.id)"
                >
                  Load directly into Lab
                </UButton>
              </div>
            </article>
          </div>
        </section>

        <!-- ------------------------------------------------------------- package -->
        <section>
          <h2 class="text-lg font-medium text-default">
            Package format
          </h2>
          <p class="mt-2 mb-4 max-w-3xl text-sm text-muted leading-relaxed">
            A <code class="text-default">.cytoidskin</code> is a ZIP (a plain <code class="text-default">.zip</code> works too). The loader
            finds <code class="text-default">skin.json</code> — or any <code class="text-default">*.skin.json</code> — at the archive root
            <em>or</em> inside one top-level folder, then resolves every relative image path against that file's folder.
          </p>
          <div class="overflow-x-auto rounded-xl border border-default mb-4">
            <table class="w-full text-left text-xs">
              <thead class="bg-elevated text-dimmed">
                <tr>
                  <th class="px-3.5 py-2.5 font-medium">
                    Entry
                  </th>
                  <th class="px-3.5 py-2.5 font-medium">
                    Rule
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="file in FILES" :key="file.path" class="border-t border-default align-top">
                  <td class="px-3.5 py-2.5 font-mono text-default whitespace-nowrap">
                    {{ file.path }}
                  </td>
                  <td class="px-3.5 py-2.5 text-muted">
                    {{ file.note }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="grid sm:grid-cols-3 gap-3">
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-xs font-medium text-default">
                32 MiB per image
              </p>
              <p class="mt-1 text-[11px] text-muted leading-relaxed">
                Decoded PNG bytes, checked while loading.
              </p>
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-xs font-medium text-default">
                128 MiB per package
              </p>
              <p class="mt-1 text-[11px] text-muted leading-relaxed">
                Sum of every image, checked across the archive.
              </p>
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-xs font-medium text-default">
                16.7 M pixels per image
              </p>
              <p class="mt-1 text-[11px] text-muted leading-relaxed">
                Width × height of the PNG header, not the drawn rectangle.
              </p>
            </div>
          </div>
          <p class="mt-4 max-w-3xl text-xs text-muted leading-relaxed">
            Image sources are relative PNG paths (<code class="text-default">assets/spark/000.png</code>) or inline
            <code class="text-default">data:image/png;base64,…</code> URIs. Absolute paths, <code class="text-default">..</code> segments,
            query strings and non-PNG files are rejected. Nothing is fetched at draw time: decode everything up front with
            <code class="text-default">loadSkinResources()</code>, then draw synchronously.
          </p>
        </section>

        <!-- -------------------------------------------------------------- schema -->
        <section>
          <h2 class="text-lg font-medium text-default">
            Document schema
          </h2>
          <p class="mt-2 mb-4 max-w-3xl text-sm text-muted leading-relaxed">
            The document is closed by default: unknown keys fail validation, except inside <code class="text-default">meta</code>, which is
            deliberately tolerant so tools can carry their own fields.
          </p>
          <pre class="overflow-x-auto rounded-xl border border-default bg-elevated p-4 text-[11px] leading-relaxed text-muted"><code>{
  "schemaVersion": 2,
  "id": "my-skin",            // 1..128 chars, not a reserved identifier
  "name": "My Skin",
  "meta": { "author": "…", "version": "1.0.0", "description": "…", "tags": ["flat"], "…": "free-form" },
  "frames": { "ring": { "type": "circle", "r": 46, "stroke": "theme:400", "strokeWidth": 4 } },
  "animations": {
    "enter": { "type": "layers", "layers": [{ "source": { "frame": "ring" } }] },
    "burst": { "type": "sequence", "fps": 15, "frames": ["burst-0", "burst-1"] }
  },
  "slots": { "click:enter": { "animation": "enter" }, "click:clear:perfect": { "animation": "burst" } }
}</code></pre>
          <div class="mt-4 grid sm:grid-cols-2 gap-3 text-xs text-muted leading-relaxed">
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                <code>frames</code>
              </p>
              Static geometry: <code class="text-default">image</code>, <code class="text-default">circle</code>,
              <code class="text-default">arc</code>, <code class="text-default">rect</code>, <code class="text-default">line</code>,
              <code class="text-default">poly</code>, <code class="text-default">ring</code>, <code class="text-default">group</code>.
              Frames accept numbers only — no clocks, no tracks.
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                <code>animations</code>
              </p>
              <code class="text-default">type: "layers"</code> composes frames with tracks and gates;
              <code class="text-default">type: "sequence"</code> plays frames by time. Animation references nest up to 32 levels.
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                <code>slots</code>
              </p>
              Binds one animation (plus an optional loop <code class="text-default">period</code>) to one engine slot. Unknown slot names are
              an error — see the slot reference below.
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                <code>meta</code>
              </p>
              <code class="text-default">author</code>, <code class="text-default">version</code>,
              <code class="text-default">description</code>, <code class="text-default">license</code>, <code class="text-default">tags</code>,
              <code class="text-default">palette</code>, <code class="text-default">grades</code> and any custom key — an opaque JSON object with
              no schema inside it. The Lab reads what it recognises and seeds previews from
              <code class="text-default">palette</code> / <code class="text-default">grades</code>; nothing in there changes how the skin is drawn.
            </div>
          </div>
        </section>

        <!-- --------------------------------------------------------- coordinates -->
        <section>
          <h2 class="text-lg font-medium text-default">
            Coordinate system
          </h2>
          <p class="mt-2 mb-4 max-w-3xl text-sm text-muted leading-relaxed">
            Every value is in design pixels, evaluated at <code class="text-default">scale = 1</code> per the Cytoid skin standard:
            <code class="text-default">unit = 128</code> is the click note's outer diameter, the origin is the note centre, and +y points down. The engine scales once at the display group, so a
            skin never sees the device scale.
          </p>

          <div class="mb-4 grid sm:grid-cols-3 gap-3 text-xs">
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="font-mono text-default">
                unit = 128
              </p>
              <p class="mt-1 text-muted leading-relaxed">
                design px per click note; every kind size is a ratio of it
              </p>
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="font-mono text-default">
                R = size / 2
              </p>
              <p class="mt-1 text-muted leading-relaxed">
                the radius to author against — 64 px for a click note, 43 px for a drag head
              </p>
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="font-mono text-default">
                heading
              </p>
              <p class="mt-1 text-muted leading-relaxed">
                chain direction in radians, 0 = up, clockwise
              </p>
            </div>
          </div>

          <div class="overflow-x-auto rounded-xl border border-default">
            <table class="w-full text-left text-xs">
              <thead class="bg-elevated text-dimmed">
                <tr>
                  <th class="px-3.5 py-2.5 font-medium">
                    Input
                  </th>
                  <th class="px-3.5 py-2.5 font-medium">
                    Available in
                  </th>
                  <th class="px-3.5 py-2.5 font-medium">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in INPUT_ROWS" :key="row.name" class="border-t border-default align-top">
                  <td class="px-3.5 py-2 font-mono text-default whitespace-nowrap">
                    {{ row.name }}
                  </td>
                  <td class="px-3.5 py-2 text-dimmed whitespace-nowrap">
                    {{ row.where }}
                  </td>
                  <td class="px-3.5 py-2 text-muted">
                    {{ row.meaning }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="missingInputs.length" class="mt-2 text-xs text-red-400">
            Undocumented inputs: {{ missingInputs.join(', ') }}
          </p>
          <p class="mt-3 max-w-3xl text-xs text-muted leading-relaxed">
            Reference them with <code class="text-default">{ "input": "R" }</code> inside any value expression —
            <code class="text-default">add</code>, <code class="text-default">multiply</code>, <code class="text-default">lerp</code>,
            <code class="text-default">clamp</code> and <code class="text-default">track</code> compose freely. Each slot only accepts the
            inputs it can actually resolve: hold inputs outside a hold slot are a validation error, not a silent zero.
          </p>
        </section>

        <!-- -------------------------------------------------------------- colours -->
        <section>
          <h2 class="text-lg font-medium text-default">
            Colour tokens
          </h2>
          <p class="mt-2 mb-4 max-w-3xl text-sm text-muted leading-relaxed">
            Colours are strings: Hex (<code class="text-default">#rgb</code>, <code class="text-default">#rgba</code>,
            <code class="text-default">#rrggbb</code>, <code class="text-default">#rrggbbaa</code>) or a
            <code class="text-default">type:shade</code> token. Shades are 50–950; 400 is the family's true colour.
          </p>

          <div class="flex flex-wrap gap-1.5 mb-5">
            <code v-for="shade in SHADES" :key="shade" class="rounded border border-default px-2 py-1 text-[11px] text-muted">{{ shade }}</code>
          </div>

          <div class="grid sm:grid-cols-2 gap-3 text-xs text-muted leading-relaxed mb-4">
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                Family scales
              </p>
              <p>
                <code v-for="family in FAMILIES" :key="family" class="mr-1.5 text-[11px]">{{ family }}:400</code>
              </p>
              <p class="mt-2">
                Follow the scan direction: <code class="text-default">click:400</code> resolves up / down automatically. Labelled
                {{ FAMILIES.length }} families.
              </p>
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                Grade and ring scales
              </p>
              <p>
                <code v-for="grade in GRADES" :key="grade" class="mr-1.5 text-[11px]">{{ grade }}:400</code>
                <code class="text-[11px]">ring:50</code>
              </p>
              <p class="mt-2">
                <code class="text-default">theme</code> picks the note palette in note slots and the bound grade palette in
                <code class="text-default">clear:*</code>, <code class="text-default">miss</code> and <code class="text-default">feedback:*</code> —
                including inside nested animations. Ring colours use the neutral ring scale.
              </p>
            </div>
          </div>

          <p class="mb-3 max-w-3xl text-xs text-muted leading-relaxed">
            Colour tracks interpolate in OKLab with premultiplied alpha, resolve palette references first, and take the same key
            timing, easing, offset and rate as numeric tracks. Bind them with <code class="text-default">{ "track": "color" }</code> on
            <code class="text-default">fill</code> / <code class="text-default">stroke</code>. An optional numeric
            <code class="text-default">driver</code> samples the ramp instead of the animation clock.
          </p>
          <pre class="overflow-x-auto rounded-xl border border-default bg-elevated p-4 text-[11px] leading-relaxed text-muted"><code>{
  "type": "layers",
  "tracks": {
    "color": {
      "keys": [
        { "at": 0, "value": "theme:400" },
        { "at": 1, "value": "perfect:400", "ease": { "type": "outCubic" } }
      ]
    }
  },
  "layers": [{ "source": { "frame": "ring" }, "properties": { "stroke": { "track": "color" } } }]
}</code></pre>
          <p class="mt-3 max-w-3xl text-xs text-muted leading-relaxed">
            A <code class="text-default">theme</code> token inside a nested animation re-binds to the enclosing slot's palette, so one
            shared clip can serve every family, kind and grade. Overriding a single scale in <code class="text-default">meta.palette</code>
            changes previews only.
          </p>
        </section>

        <!-- -------------------------------------------------------------- images -->
        <section>
          <h2 class="text-lg font-medium text-default">
            Images and frame sequences
          </h2>
          <p class="mt-2 mb-4 max-w-3xl text-sm text-muted leading-relaxed">
            Animations have an explicit <code class="text-default">type</code>. A <code class="text-default">sequence</code> references any
            static frame, including image or group frames, and is the way to play a PNG flipbook. Image rectangles are design
            coordinates and are independent of the source pixel resolution.
          </p>
          <pre class="overflow-x-auto rounded-xl border border-default bg-elevated p-4 text-[11px] leading-relaxed text-muted"><code>{
  "frames": {
    "burst-0": { "type": "image", "src": "assets/burst/000.png", "x": -64, "y": -64, "w": 128, "h": 128 },
    "burst-1": { "type": "image", "src": "assets/burst/001.png", "x": -64, "y": -64, "w": 128, "h": 128 }
  },
  "animations": {
    "burst": { "type": "sequence", "fps": 15, "frames": ["burst-0", "burst-1"] },
    "sweep": { "type": "sequence", "frames": ["burst-0", "burst-1"] }
  }
}</code></pre>
          <div class="mt-4 grid sm:grid-cols-2 gap-3 text-xs text-muted leading-relaxed">
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                Fixed <code>fps</code>
              </p>
              Frames are sampled by elapsed seconds:
              <code class="text-default">min(floor(max(0, elapsed) × fps), frames.length − 1)</code>. A short sequence holds its last frame
              until the window ends — append a fully transparent frame to hide early. A long one stops at the window end.
            </div>
            <div class="rounded-xl border border-default px-4 py-3">
              <p class="text-default font-medium mb-1">
                No <code>fps</code>
              </p>
              All frames are distributed evenly over the parent window:
              <code class="text-default">min(floor(progress × frames.length), frames.length − 1)</code>. Use this for a pre-rendered enter
              sequence that must adapt to any approach duration.
            </div>
          </div>
          <p class="mt-3 max-w-3xl text-xs text-muted leading-relaxed">
            <code class="text-default">source.sample</code> opts into retiming: for a sequence, 0..1 maps to its natural
            <code class="text-default">frames.length / fps</code> duration, so 1..0 plays it backwards. Loop slots wrap around the engine
            period — override it with an absolute <code class="text-default">period</code> in seconds; the wrap is a hard cut, so the first
            and last pose must agree. <code class="text-default">period: 0</code> freezes the loop on its first frame.
          </p>
        </section>

        <!-- --------------------------------------------------------------- slots -->
        <section>
          <h2 class="text-lg font-medium text-default">
            Slot reference
          </h2>
          <p class="mt-2 mb-4 max-w-3xl text-sm text-muted leading-relaxed">
            Slot keys are <code class="text-default">&lt;kind&gt;:&lt;path&gt;</code>. Every kind owns its own enter, clear, miss and exit
            clips, so the same kind can be styled differently from the others. Ten kinds: click, hold, long-hold, drag-head, drag-child,
            flick, click-drag-head, click-drag-child, drop-click, drop-drag.
          </p>
          <div class="overflow-x-auto rounded-xl border border-default">
            <table class="w-full text-left text-xs">
              <thead class="bg-elevated text-dimmed">
                <tr>
                  <th class="px-3.5 py-2.5 font-medium">
                    Slot path
                  </th>
                  <th class="px-3.5 py-2.5 font-medium">
                    Kinds
                  </th>
                  <th class="px-3.5 py-2.5 font-medium">
                    Mode / clock
                  </th>
                  <th class="px-3.5 py-2.5 font-medium">
                    Notes
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in SLOT_ROWS" :key="row.slot" class="border-t border-default align-top">
                  <td class="px-3.5 py-2 font-mono text-default whitespace-nowrap">
                    <span class="text-dimmed">&lt;kind&gt;:</span>{{ row.slot }}
                  </td>
                  <td class="px-3.5 py-2 text-dimmed whitespace-nowrap">
                    {{ row.kinds }}
                  </td>
                  <td class="px-3.5 py-2 text-muted whitespace-nowrap">
                    <span class="text-default">{{ row.mode }}</span> · {{ row.clock }}
                  </td>
                  <td class="px-3.5 py-2 text-muted">
                    {{ row.notes }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-3 max-w-3xl text-xs text-muted leading-relaxed">
            <code class="text-default">drop-click:exit</code> and <code class="text-default">drop-drag:exit</code> define the standard drop exit
            contract: a {{ t.exit.drop.duration }} s linear fade (drop 1 → 0, power 1) that starts at the chart hit time while the note
            keeps riding past the scanline by up to <code class="text-default">{{ t.exit.drop.travel }}</code> of the board — the fade
            <em>is</em> the miss, so a <code class="text-default">&lt;kind&gt;:miss</code> clip on a drop kind that has no
            <code class="text-default">&lt;kind&gt;:exit</code> is reported as <code class="text-default">drop-exit-contract</code>. A fast approach
            compresses the exit clock so the ride and the fade finish together.
          </p>
          <p class="mt-3 max-w-3xl text-xs text-muted leading-relaxed">
            On every other kind <code class="text-default">&lt;kind&gt;:miss</code> is Classic-only: the PR #110 Flat runtime draws misses
            through <code class="text-default">&lt;kind&gt;:exit</code> plus
            <code class="text-default">&lt;kind&gt;:feedback:judgement:miss</code>, and never plays
            <code class="text-default">&lt;kind&gt;:miss</code> (<code class="text-default">miss-classic-only</code>). A complete kind should
            therefore bind <code class="text-default">&lt;kind&gt;:exit</code>: there is no runtime fallback to
            <code class="text-default">enter(1)</code>, so the note simply disappears once it passes the scanline
            (<code class="text-default">unbound-exit</code>). The same applies to a hold kind that binds neither
            <code class="text-default">press</code> nor <code class="text-default">progress</code> — neither the head nor the progress ring
            is drawn (<code class="text-default">unbound-hold-layers</code>).
          </p>
        </section>

        <!-- ----------------------------------------------------------- Standard constraints -->
        <section>
          <aside class="rounded-xl border border-amber-500/35 bg-amber-500/5 p-5">
            <div class="flex items-center gap-2.5 mb-3">
              <UIcon name="i-lucide-shield-alert" class="size-4 text-amber-300" />
              <h2 class="text-[15px] font-medium text-default">
                Cytoid Skin Standard constraints &amp; runtime notes
              </h2>
            </div>
            <ul class="space-y-2.5 text-xs text-muted leading-relaxed">
              <li>
                <b class="text-default">Curved dashes are not supported.</b> A <code class="text-default">dash</code> on an arc or poly frame is
                unsupported in-game and renders nothing — the Web Lab still previews it. <code class="text-default">diagnoseSkin</code>
                reports this as <code class="text-default">curved-dash</code>.
              </li>
              <li>
                <b class="text-default">Ring dashes draw solid.</b> Dash properties on a <code class="text-default">ring</code> frame are
                dropped in-game, so the ring paints as a continuous band (<code class="text-default">ring-dash</code>).
              </li>
              <li>
                <b class="text-default">Images paint on clear / miss / feedback FX slots only.</b> Image frames are supported on FX surfaces;
                an image frame bound to an enter, exit, body or chain slot renders nothing on device while the Web Lab still shows it
                (<code class="text-default">image-non-fx</code>).
              </li>
              <li>
                <b class="text-default">Three slot paths are never drawn.</b> <code class="text-default">hold:loopOver</code> and
                <code class="text-default">long-hold:loopOver</code> have no sink in PR #110: <code class="text-default">loopUnder</code> and
                <code class="text-default">press</code> compose on the head mesh and <code class="text-default">progress</code> draws below the
                heads (<code class="text-default">unrendered-slot</code>). <code class="text-default">click-drag-head:active</code> is never
                queried either — only <code class="text-default">drag-head:active</code> is drawn, and click-drag chains use the engine-drawn
                drag indicator (<code class="text-default">unrendered-slot</code>).
              </li>
              <li>
                <b class="text-default">Hold layers paint in a fixed order.</b> The hold line (<code class="text-default">body</code>) comes
                first, the <code class="text-default">progress</code> ring below the heads, then <code class="text-default">loopUnder</code> and
                <code class="text-default">press</code> on the head mesh. A slot cannot reorder itself.
              </li>
              <li>
                <b class="text-default"><code>hold:body</code> gets no hold duration.</b> PR #110 passes
                <code class="text-default">HoldDuration = null</code> for the short hold body, so <code class="text-default">duration</code> and
                <code class="text-default">remaining</code> resolve to 0 there; only <code class="text-default">long-hold:body</code> receives
                the real duration (<code class="text-default">hold-body-duration</code>).
              </li>
              <li>
                <b class="text-default">Maximum draw depth is {{ MAX_DRAW_DEPTH }}.</b> That is 40 painter stack levels minus 3 reserved
                for engine wrappers. Exceeding it is a compile-time <b class="text-default">error</b>, not a warning,
                in PR #110: <code class="text-default">validateSkin</code> and <code class="text-default">diagnoseSkin</code> reject the slot and
                the skin does not load (<code class="text-default">draw-depth</code>).
              </li>
              <li>
                <b class="text-default">Isolate is approximated.</b> <code class="text-default">isolate</code> groups are folded into plain
                opacity in-game, so offscreen compositing differences between overlapping children are lost
                (<code class="text-default">isolate-approx</code>).
              </li>
              <li>
                <b class="text-default"><code>blend: "add"</code> needs an additive sink.</b> Additive layers on
                <code class="text-default">clear:*</code>, <code class="text-default">miss</code>, <code class="text-default">feedback:*</code>
                and the hold <code class="text-default">press</code> / <code class="text-default">loopUnder</code> slots are batched into
                their own mesh, so their interleaving with normal layers is not preserved
                (<code class="text-default">blend-add</code>). On <code class="text-default">enter</code>,
                <code class="text-default">exit</code>, <code class="text-default">active</code>, <code class="text-default">body</code>,
                <code class="text-default">progress</code> and <code class="text-default">chainLink</code> there is no additive mesh and the
                layers degrade to normal blending (<code class="text-default">blend-add-degraded</code>).
              </li>
              <li>
                <b class="text-default"><code>meta</code> is an opaque JSON object.</b> The standard enforces no schema inside it, so a
                document may carry any fields there. The Lab reads <code class="text-default">author</code>,
                <code class="text-default">version</code>, <code class="text-default">description</code> and
                <code class="text-default">tags</code> when they have the expected types and ignores the rest;
                <code class="text-default">meta.palette</code> and <code class="text-default">meta.grades</code> only seed previews and the
                Lab's “Apply skin's meta.palette” action — the game colours notes from the player / chart config
                (<code class="text-default">meta-palette-info</code>).
              </li>
            </ul>
            <p class="mt-3.5 text-[11px] text-dimmed leading-relaxed">
              Run <code class="text-default">diagnoseSkin(document, { fallback: true })</code> in the Lab before shipping: warnings are
              advisory, errors block loading. With <code class="text-default">fallback: false</code> every required slot must be bound by
              your document alone.
            </p>
          </aside>
        </section>
      </div>
    </UPageBody>
  </div>
</template>
