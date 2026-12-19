#!/usr/bin/env node
/**
 * build.mjs  —  Per-project static build for the vertical-signage kiosk
 *
 * Usage:   node build.mjs
 * Output:  deploy/{projectCode}/index.html   (one folder per active project)
 *          deploy/{projectCode}/netlify.toml
 *
 * How it works:
 *   1. Fetches all projects where isActive == true from Sanity.
 *   2. For each project fetches playlist, providers (with offers), notices, categoryConfig.
 *   3. Injects the data as window.__BAKED__ into a copy of vertical-signage.html.
 *   4. Writes the copy to deploy/{code}/index.html.
 *
 * Schema notes (post-migration):
 *   - media.enabled       → media.isActive
 *   - media.allProjects   → media.scope == "global"
 *   - media.category      → removed; use offer.category (or playlistItem.touchExploreCategory)
 *   - media.startAt/endAt → removed; schedule lives only on playlistItem
 *   - provider.nameEN/TH  → provider.name_th / provider.name_en
 *   - playlistItem.imageDurationOverride → playlistItem.displayDuration
 *   - playlistItem.touchExploreDefaultOffer → playlistItem.touchExploreDefaultProvider
 *   - buildingUpdate type → media(kind="notice", category="buildingUpdates")
 *   - categoryConfig.categories[].subcategories → flat string[]
 *   - categoryConfig.categories[].fallbackSubcategoryId → defaultSubcategory
 *
 * Requirements:  Node.js 18+ (uses native fetch, fs/path/url built-ins)
 */

import { readFileSync, mkdirSync, writeFileSync, copyFileSync, cpSync, existsSync } from 'fs'
import { join, dirname }                                        from 'path'
import { fileURLToPath }                                        from 'url'
import { createHash }                                           from 'crypto'
import { selectWithPolicy, profileToRow, remarksFor, PROFILE_PROJECTION, closedTooLong, CLOSED_DAYS } from './board-engine.mjs'

/* แถวบอร์ด → รายการห้องใน popup — mirror ของ profileToOrderItem ใน tools/seed-board-offers.mjs
   และ UnitBoardsTool.unitToOrderItem (KEEP IN SYNC) · shape = ที่ player อ่าน (key, maxQty, sold) */
const BED_SLUG = { studio: 'studio', '1bed': '1bed', '2bed': '2bed', '3bed': '3bed', '4bed': '4bedplus' }
const OI_BED_TH = { studio: 'สตูดิโอ', '1bed': '1 ห้องนอน', '2bed': '2 ห้องนอน', '3bed': '3 ห้องนอน', '4bed': '4 ห้องนอน+' }
const OI_BED_EN = { studio: 'Studio', '1bed': '1 Bedroom', '2bed': '2 Bedroom', '3bed': '3 Bedroom', '4bed': '4 Bed+' }
const OI_ZONE_TH = { low: 'ชั้นล่าง', mid: 'ชั้นกลาง', high: 'ชั้นสูง' }
const OI_ZONE_EN = { low: 'Low floor', mid: 'Mid floor', high: 'High floor' }
/* รูปห้องที่เจ้าของส่งมาและเปิดให้แสดง (photosPublic) เท่านั้น — รูปจากประกาศเอเจนต์
   ที่ทีมเก็บไว้ใช้ภายในไม่ขึ้นจอ (กติกาเดิม) · 26 ต.ค. 2569: ห้องมีรูปได้ไอคอนบนบอร์ด
   แตะแล้วดูรูป+รายละเอียดบนจอ */
const PHOTO_PROJECTION = `photosPublic, "photos": photos[0...24].asset->url, features,
  "card": fbInfographic{ headline1, headline2, highlights, "hero": heroPhoto.asset->url }`
const roomPhotos = p => p?.photosPublic === true ? (p.photos ?? []).filter(Boolean) : []

function boardOrderItem(p, mode) {
  const fl = p.floorActual != null
    ? { th: `ชั้น ${p.floorActual}`, en: `Floor ${p.floorActual}` }
    : { th: OI_ZONE_TH[p.floorZone] ?? '', en: OI_ZONE_EN[p.floorZone] ?? '' }
  return {
    key: p.refCode,
    maxQty: 1,
    name_th: `${OI_BED_TH[p.bedType] ?? p.bedType} · ${p.sqm} ตรม. · ${fl.th}`,
    name_en: `${OI_BED_EN[p.bedType] ?? p.bedType} · ${p.sqm} sqm · ${fl.en}`,
    price: mode === 'rent' ? `${(p.priceTHB / 1e3).toFixed(1)}K ฿/ด.` : `${(p.priceTHB / 1e6).toFixed(1)}M`,
    priceTHB: p.priceTHB ?? null,
    sold: p.dealStage === 'closed' ? true : null,
    image: roomPhotos(p)[0] ? `${roomPhotos(p)[0]}?w=240&h=240&fit=crop&auto=format` : null,
    // ห้องมีรูป: จอเปิดหน้า "รูป + รายละเอียด" ของห้องนี้ได้ (player openRoom)
    ...(roomPhotos(p).length ? {
      photos: roomPhotos(p),
      room: {
        sqm: p.sqm ?? null, floor: p.floorActual ?? null, zone: p.floorZone ?? null,
        psqm: p.pricePerSqm ?? (p.sqm && p.priceTHB ? Math.round(p.priceTHB / p.sqm) : null),
        flags: remarksFor(p), features: (p.features ?? []).filter(Boolean).slice(0, 8),
        owner: p.postedByOwner === true,
      },
    } : {}),
  }
}
import { marketModel, expectedPsqm, valueVsExpected } from './market-model.mjs'

/* ชนิดห้องต้องมีอย่างน้อยเท่านี้ถึงจะได้สไลด์ของตัวเอง */
const SEG_MIN = 1  // เจ้าของงานสั่ง 2026-08-10: ทุกชนิดที่มีห้อง (แม้ 1) ได้สไลด์ (ไม่งั้นตึกห้องน้อยเช่น Mahogany ไม่มี media)

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── Sanity credentials ────────────────────────────────────────────────────────
// Token is read from the environment — never hardcoded.
// Local dev: run with  node --env-file=.env build.mjs
// CI/CD:     set SANITY_TOKEN as a secret environment variable.
const SANITY_PROJECT_ID = 'awjj9g8u'
const SANITY_DATASET    = 'production'
const SANITY_API_VER    = '2024-01-01'
const SANITY_TOKEN      = process.env.SANITY_TOKEN ?? ''
if (!SANITY_TOKEN) { console.error('ERROR: SANITY_TOKEN env var is not set.'); process.exit(1) }

// ── GROQ helper ───────────────────────────────────────────────────────────────
async function sanityFetch(query, dataset = SANITY_DATASET) {
  // perspective=published is LOAD-BEARING for the Pending-Changes workflow:
  // with an authorized token the default (raw) perspective ALSO returns
  // drafts.* documents, so unreviewed drafts could leak onto screens.
  // Published-only keeps the pipeline invariant: "draft never airs".
  const url =
    `https://${SANITY_PROJECT_ID}.api.sanity.io` +
    `/v${SANITY_API_VER}/data/query/${dataset}` +
    `?query=${encodeURIComponent(query)}&perspective=published`
  const r = await fetch(url, { headers: { Authorization: `Bearer ${SANITY_TOKEN}` } })
  if (!r.ok) throw new Error(`Sanity ${r.status}: ${await r.text()}`)
  return (await r.json()).result
}

// ── 1. Fetch all active projects ──────────────────────────────────────────────
console.log('Fetching active projects from Sanity…')
const projects = await sanityFetch(
  `*[_type == "project" && isActive == true]{ _id, title, "code": code.current, kioskBaseUrl, "virtualSite": virtualSite{ enabled, "playerFrom": playerFrom->code.current } }`
)

if (!projects?.length) {
  console.error('No active projects found. Aborting.')
  process.exit(1)
}
console.log(`Found ${projects.length} active project(s): ${projects.map(p => p.code).join(', ')}`)

// Baked player HTML per project code (used by the virtual-site publish step after the loop,
// so a project may show another project's player via virtualSite.playerFrom).
const builtHtml = {}
const vsitePublish = []

// ── 2. Read the SW once; the HTML player template is chosen per project below ──
const swSource = readFileSync(join(__dirname, 'sw.js'), 'utf8')

// Split-flap unit-price board template (FOR RENT / FOR SALE), baked per project
// per mode to ../{code}/board/{mode}/index.html from published unitBoard docs.
const boardTemplate = readFileSync(join(__dirname, 'board.html'), 'utf8')
// สองหน้าตาของบอร์ดเดียวกัน: split-flap (/board/) กับ การ์ด 3 ภาษา (/board-cards/)
// ใช้ข้อมูลชุดเดียวกัน — media doc ชี้ URL ไหนก็ได้ตามที่โครงการเลือก
const cardsTemplate = readFileSync(join(__dirname, 'board-cards.html'), 'utf8')
// Card board v2 (หนึ่งรอบ = ภาษาเดียว · คุ้ม% + สถานะคู่กัน · เรียงตามชั้น · ป้ายขนาด ·
// ขายโชว์ ล้านบาท + ฿/ตร.ม.) = ค่าเริ่มต้นของทุกตึก (canary 39bs → lumpini-24 → ทั้งหมด)
// URL เดิม (/board-cards/...) จึงไม่ต้องแตะ media ใน Sanity
// ถอยตึกไหนกลับแบบเดิม = ใส่ code ใน CARDS_V1 แล้ว rebuild
const CARDS_V1 = new Set([])
const useCardsV2 = code => !CARDS_V1.has(code)
// แตะการ์ดห้องบนจอ → popup เลือกห้องนั้นไว้ให้ (player + board-cards-v2)
// เปิดทุกตึกแล้ว (canary 39-by-sansiri 13 ต.ค. → ทั้งหมด) · ปิดตึกไหน = ใส่ code ใน BOARD_TAP_OFF
// แล้ว rebuild (การ์ดไม่มีลูกศร/ข้อความ ไม่รับแตะ — แบบเดิม)
const BOARD_TAP_OFF = new Set([])
const cardsTemplateV2 = readFileSync(join(__dirname, 'board-cards-v2.html'), 'utf8')
/* Listing ad (board-ad.html → /board-cards/ad/) — หน้าแรกแบบโฆษณา: รูปตึก + โลโก้ + การ์ดห้องที่มี
   รูปจริงสลับกัน · ออกอากาศ "เพิ่ม" เป็นสไลด์หนึ่งใบหน้าบอร์ดเดิม (บอร์ดเดิมยังอยู่ครบ)
   ตึกพร้อมเมื่อ (1) มีไฟล์ img/board-ad/<code>/hero.(jpg|webp|png) + logo.(png|svg|webp)
   (2) ห้องบนบอร์ดที่เจ้าของเปิดรูป ≥ AD_MIN_UNITS (เช่า+ขายรวมกัน) — ไม่ครบ = ไม่ bake ไม่มีสไลด์
   ปิดตึกไหน = ใส่ code ใน BOARD_AD_OFF แล้ว rebuild */
const adTemplate = readFileSync(join(__dirname, 'board-ad.html'), 'utf8')
const AD_MIN_UNITS = 3
const AD_SECONDS = 32            // การ์ดเลื่อนทุก 4 วิ → 8 จังหวะต่อรอบ
const BOARD_AD_OFF = new Set([])
/* Room cards (room-cards.html → /board-cards/rooms/) — the IG-story card, one room at a
   time, every room on the board that has owner photos (rent and sale = separate cards).
   REPLACES the unit boards: with room cards on, every board slide (/board/, /board-cards/
   and the listing ad) is dropped from the playlist — even when the building has no photo
   room yet (owner's call 2026-12-08: "เอาออกหมด"). Rollback per building = put its code
   in ROOM_CARDS_OFF and rebuild (boards come back untouched — their media never changed). */
const ROOM_CARDS_OFF = new Set([])
const ROOM_SECONDS = 7           // per card — must match PER_ROOM_MS in room-cards.html
const roomCardsTemplate = readFileSync(join(__dirname, 'room-cards.html'), 'utf8')
/* Room reel (room-reel.html → same /board-cards/rooms/ path) — the lobby "clip" played
   live from photos instead of a video file: opener per mode, each room's summary page +
   3 photo pages + price card. Canary per building; copy (headlines, room labels, fixed
   photos) lives in img/room-reel/<code>.json, price from Sanity. Rooms not in the file
   (or no longer on the board) are left out. Rollback = drop the code from REEL_ON and
   rebuild → the room cards come back. Timing must match room-reel.html. */
const REEL_ON = new Set(['39-by-sansiri', 'lumpini-24', 'noble-be19', 'the-room-skv21'])
const reelTemplate = readFileSync(join(__dirname, 'room-reel.html'), 'utf8')
const reelCopy = code => {
  const f = join(__dirname, 'img', 'room-reel', `${code}.json`)
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
}
// building wordmark + location line on the card (bottom-right). The logo is the
// building's projectSite.logoOnDark in Sanity (the one place building logos live);
// none there = the name in type, with a build warning so the gap gets seen.
const ROOM_CARD_LINE = {
  '39-by-sansiri':  'Sukhumvit 39 · BTS Phrom Phong',
  'lumpini-24':     'Sukhumvit 24 · BTS Phrom Phong',
  'the-room-skv21': 'Sukhumvit 21 · MRT Sukhumvit',
  'noble-be19':     'Sukhumvit 19 · BTS Asok',
  'siri-at-sukhumvit-rent-space': 'Sukhumvit 38 · BTS Thong Lo',
  'siamese-thirty-nine':          'Sukhumvit 39 · BTS Phrom Phong',
}
const adAssets = code => {
  const dir = join(__dirname, 'img', 'board-ad', code)
  const hero = ['hero.jpg', 'hero.webp', 'hero.png'].find(f => existsSync(join(dir, f)))
  const logo = ['logo.png', 'logo.svg', 'logo.webp'].find(f => existsSync(join(dir, f)))
  return hero && logo ? { dir, hero, logo } : null
}

// unitProfile.projectName is a free string from the scraping pipeline and does
// not always equal project.title ("The Lumpini 24" vs "Lumpini 24") — map per
// code here until profiles carry a real project reference.
const UNIT_PROJECT_NAMES = {
  '39-by-sansiri':  ['39 by Sansiri'],
  'lumpini-24':     ['The Lumpini 24', 'Lumpini 24'],
  'the-room-skv21': ['The Room Sukhumvit 21'],
  'noble-be19':     ['Noble BE19'],
  'mahogany-tower': ['Mahogany Tower'],
  'noble-geo':      ['Noble Geo'],
  'park24':         ['Park 24'],
  'siri-at-sukhumvit-rent-space': ['Siri at Sukhumvit'],
  'siamese-thirty-nine':          ['Siamese Thirty Nine'],
}

// Contact gate (criteria: "board rows must be reachable"): a unit qualifies
// only when the team has confirmed a contact — unitSource.bestContact.phone in
// the PRIVATE `internal` dataset. Fetched once; the phone itself never leaves
// the build (only refCodes are used).
console.log('Fetching contact-verified refCodes from internal dataset…')
let CONTACTABLE = new Set()
// Real floor number per unit. floorZone buckets 24 storeys into LOW/MID/HIGH,
// which made genuinely different units read identically on the board ("1 นอน ·
// 56 ตรม. · ชั้นกลาง" was three units on floors 17, 21 and 22). The floor number
// itself is public on every source listing — only the contact phone is private.
let FLOOR_BY_REF = new Map()
try {
  const refs = await sanityFetch(
    `*[_type == "unitSource" && defined(bestContact.phone) && bestContact.phone != ""].refCode`,
    'internal'
  )
  CONTACTABLE = new Set(refs ?? [])
  const floors = await sanityFetch(
    `*[_type == "unitSource" && defined(floorActual)]{ refCode, floorActual }`,
    'internal'
  )
  FLOOR_BY_REF = new Map((floors ?? []).map(f => [f.refCode, f.floorActual]))
  console.log(`  ${CONTACTABLE.size} unit(s) have a verified contact · ${FLOOR_BY_REF.size} with a real floor`)
} catch (e) {
  console.warn(`  ⚠  internal dataset unreachable (${e.message}) — boards fall back to manual rows`)
}

/* ค่าคงที่ของตลาด (floor premium · yield · ราคาอ้างอิง) ต้องคิดจากทุกตึกพร้อมกัน
   ค่ากลางที่ตึกซึ่งข้อมูลไม่พอจะยืมไปใช้ มาจากตึกอื่นทั้งหมด — ดึงรอบเดียวตรงนี้
   แล้วใช้ตัวเดียวกับที่หน้า Building Analysis พิมพ์ออกมา (market-model.mjs) */
console.log('Building market model (floor premium · yield) from all buildings…')
const ALL_PROFILES = await sanityFetch(
  `*[_type == "unitProfile" && status in ["candidate","verified","published"] && defined(pricePerSqm)]{
     refCode, intent, projectName, pricePerSqm }`)
const MARKET = marketModel((ALL_PROFILES ?? []).map(p => ({
  building: p.projectName, intent: p.intent, psqm: p.pricePerSqm,
  floor: FLOOR_BY_REF.get(p.refCode) ?? null,
})))
console.log(`  floor premium กลาง ${Math.round(MARKET.fpSale).toLocaleString()} ฿/ตร.ม./ชั้น · yield กลาง ${(MARKET.avgYield * 100).toFixed(2)}%`)

// Per-project player template. Most projects use the proven vertical-signage.html.
// The kiosk player is vertical-signage.html (formerly mockup-v7.html — renamed once it
// became the player for every project; the previous player is preserved in git history).
// PLAYER_BY_CODE is a per-project override map — empty means everyone gets the default.
const PLAYER_BY_CODE = { }
const DEFAULT_PLAYER = 'vertical-signage.html'

// Playlist projections. vertical-signage uses the minimal set; mockup-v7 needs the
// rich set (provider object/logo, eyebrow, sub, CTAs, menu/order items). The rich
// projection is copied verbatim from mockup-v7's own runtime query so the baked
// data matches exactly what that player reads. Keyed per project so switching only
// 39-by-sansiri to mockup-v7 doesn't change every other project's baked output.
const PLAYLIST_PROJ_MIN = `
        "kind":            media->kind,
        "title":           media->title,
        "mediaType":       select(
                             defined(media->type)                 => media->type,
                             defined(media->videoFile.asset)      => "video",
                             count(media->imageFiles) > 0         => "image",
                             defined(media->imageFile.asset)      => "image",
                             defined(media->posterImage.asset)    => "image"
                           ),
        "url":             select(
                             media->type == "image" => coalesce(media->imageFiles[0].asset->url, media->imageFile.asset->url, media->posterImage.asset->url),
                             media->type == "video" => media->videoFile.asset->url,
                             media->type == "web"   => media->webUrl,
                             coalesce(media->videoFile.asset->url, media->imageFiles[0].asset->url, media->imageFile.asset->url, media->posterImage.asset->url)
                           ),
        "images":          media->imageFiles[].asset->url,
        "expiresAt":       media->expiresAt,
        "category":        coalesce(touchExploreCategory, media->offer->category),
        "defaultDuration": media->defaultImageDuration,
        "displayDuration": displayDuration,
        "offerSlug":       media->offer->slug.current,
        "providerSlug":    coalesce(touchExploreDefaultProvider->slug.current, media->offer->provider->slug.current),
        touchExploreCategory,
        notes`
const PLAYLIST_PROJ_V7 = `
        "kind":               media->kind,
        "title":              media->title,
        // English headline. media.altText is the media's OWN English title (the
        // Thai side reads media.title, not the offer's) — so it wins, with the
        // offer's English title as the fallback for promos that never set it.
        // Notices carry no offer at all: without altText an English viewer used
        // to read the Thai announcement on the slide, in the tap popup and on
        // the QR handoff step.
        "title_en":           coalesce(media->altText, media->offer->title_en),
        "eyebrow":            media->offer->category,
        "sub_th":             media->offer->description_th,
        "sub_en":             media->offer->description_en,
        "mediaType":          select(
                                defined(media->type)              => media->type,
                                defined(media->videoFile.asset)   => "video",
                                defined(media->imageFile.asset)   => "image",
                                defined(media->posterImage.asset) => "image"
                              ),
        "url":                select(
                                media->type == "image" => coalesce(media->imageFiles[0].asset->url, media->imageFile.asset->url, media->posterImage.asset->url),
                                media->type == "video" => media->videoFile.asset->url,
                                media->type == "web"   => media->webUrl,
                                coalesce(media->videoFile.asset->url, media->imageFile.asset->url, media->imageFiles[0].asset->url, media->posterImage.asset->url)
                              ),
        "images":             media->imageFiles[].asset->url,
        "expiresAt":          media->expiresAt,
        "poster":             media->posterImage.asset->url,
        "videoShowCta":       media->videoShowCta,
        "videoEndCard":       media->videoEndCard,
        "endCardImg":         media->endCardImage.asset->url,
        "offerImg":           coalesce(media->offer->primaryImage.asset->url, media->offer->images[0].asset->url, media->offer->listingImages[0].asset->url),
        "category":           coalesce(touchExploreCategory, media->offer->category),
        "defaultDuration":    media->defaultImageDuration,
        "defaultImageDuration": media->defaultImageDuration,
        "imageDurationOverride": displayDuration,
        "displayDuration":    displayDuration,
        "offerSlug":          media->offer->slug.current,
        // Usage counters key on this — see the twin comment in vertical-signage.html.
        // Both projections must carry it or a baked screen and a live one report
        // the same slide under different ids.
        "mediaId":            media->_id,
        "providerSlug":       coalesce(touchExploreDefaultProvider->slug.current, media->offer->provider->slug.current),
        "providerImage":      coalesce(media->offer->provider->coverImage.asset->url, media->offer->provider->logo.asset->url),
        "listing":            media->offer->listing,
        "price":              media->offer->price,
        "availability":       media->offer->availability,
        "listingImages":      media->offer->listingImages[].asset->url,
        "ctaType":            media->offer->ctaType,
        "ctaLabel":           media->offer->ctaLabel,
        "ctaURL":             media->offer->ctaURL,
        "ctaType2":           media->offer->ctaType2,
        "ctaLabel2":          media->offer->ctaLabel2,
        "ctaURL2":            media->offer->ctaURL2,
        "deepLink":           media->offer->deepLink,
        "displayMode":        media->offer->displayMode,
        "validFrom":          media->offer->validFrom,
        "validTo":            media->offer->validTo,
        "menuItems":          media->offer->menuItems[]{ name_th, name_en, price, "image": image.asset->url },
        "offerId":            media->offer->_id,
        "orderItems":         media->offer->orderItems[]{ name_th, name_en, price, priceTHB, "key": coalesce(refCode, _key), maxQty, sold, "image": image.asset->url },
        "fulfillment":        media->offer->fulfillment,
        "payOnline":          media->offer->payOnline,
        "booking":            media->offer->booking,
        "eventInfo":          media->offer->eventInfo,
        "provider":           media->offer->provider->{
                                "slug": slug.current, name_th, name_en, displayName, category,
                                locationText, mapUrl, phone, lineId, website, openingHours, amenities,
                                description_th, description_en, defaultHandoffType, unitRef,
                                booking, openDays, openTime, closeTime,
                                "logo": logo.asset->url, "coverImage": coverImage.asset->url,
                                "offers": *[_type=="offer" && provider._ref == ^._id && status == true
                                    && (scope == "global" || !defined(scope) || "__PID__" in projects[]._ref)][0...8]{
                                    "slug": slug.current, title_th, title_en, price,
                                    "img": coalesce(primaryImage.asset->url, images[0].asset->url, listingImages[0].asset->url)
                                }
                              },
        touchExploreCategory,
        notes`

// ── 2b. Fetch global category config once (singleton, shared by all projects) ─
console.log('Fetching global category config…')
const globalCategoryConfig = await sanityFetch(`
  *[_id == "categoryConfig-global"][0]{
    categories[]{
      id,
      label,
      ctaItem,
      defaultSubcategoryId,
      subcategories[]{ id, label }
    }
  }
`)

// ── 3. Build a deploy folder for each project ─────────────────────────────────
for (const project of projects) {
  const { _id: projectId, code, title } = project
  // the Netlify site can be shorter than the code (siamese-thirty-nine → siamese-39):
  // board slides point at kioskBaseUrl, so that host counts as ours too
  const siteHost = (() => { try { return new URL(project.kioskBaseUrl).hostname } catch { return '' } })()
  const tplFile = PLAYER_BY_CODE[code] || DEFAULT_PLAYER
  const templateHtml = readFileSync(join(__dirname, tplFile), 'utf8')
  // __PID__ = โปรเจ็กต์ที่กำลัง build → กรอง "offers อื่นของร้านนี้" (nested provider->offers)
  // ให้เหลือเฉพาะ scope global หรือที่ผูกกับโปรเจ็กต์นี้ (เดิมดึงทุกโครงการ → offer 39bs หลุดไป Mahogany)
  const playlistProjection = PLAYLIST_PROJ_V7.replace(/__PID__/g, projectId)   // single player → always the rich projection
  console.log(`\nBuilding [${code}] ${title}…  (player: ${tplFile})`)

  // Fetch all project-scoped data in parallel
  const unitProjectNames = UNIT_PROJECT_NAMES[code] ?? [title, `The ${title}`]
  const [playlist, rawProviders, notices, unitBoards, unitProfiles] = await Promise.all([

    // ── Playlist ─────────────────────────────────────────────────────────────
    // Active slots whose slot schedule passes AND media is active promo scoped to project.
    // Slot schedule (startAt/endAt) lives only on playlistItem — no media-level schedule.
    sanityFetch(`
      *[
        _type == "playlistItem" &&
        project._ref == "${projectId}" &&
        enabled == true &&
        (!defined(startAt) || startAt <= now()) &&
        (!defined(endAt)   || endAt   >  now()) &&
        media->isActive == true &&
        media->kind in ["promo", "notice"] &&
        (media->kind != "notice" || !defined(media->expiresAt) || media->expiresAt > now()) &&
        (media->scope == "global" || "${projectId}" in media->projects[]._ref)
      ] | order(order asc){ ${playlistProjection} }
    `),

    // ── Providers (global; scoped via their offers) ───────────────────────────
    // Fetch providers that have at least one active offer available to this project.
    // Offers are included nested per provider for the kiosk detail view.
    sanityFetch(`
      *[
        _type == "provider" &&
        status == true
      ]{
        "slug":          slug.current,
        name_th,
        name_en,
        providerType,
        displayName,
        locationText,
        // mapUrl + amenities are read by the detail popup opened from a category
        // card (amenities render as the tag row of the "ดูร้าน" body). The
        // playlist projection above already carries them; this one didn't, so
        // the same shop showed tags from a slide tap and none from a menu tap.
        mapUrl,
        amenities,
        phone,
        lineId,
        website,
        openingHours,
        booking, openDays, openTime, closeTime,
        "logo":          logo.asset->url,
        "coverImage":    coverImage.asset->url,
        description_th,
        description_en,
        defaultHandoffType,
        unitRef,
        "offers": *[
          _type == "offer" &&
          provider._ref == ^._id &&
          status == true &&
          (scope == "global" || !defined(scope) || "${projectId}" in projects[]._ref)
        ]{
          "slug":         slug.current,
          title_th,
          title_en,
          category,
          subCategories,
          description_th,
          description_en,
          "primaryImage": coalesce(primaryImage.asset->url, images[0].asset->url),
          "images":       images[].asset->url,
          ctaType,
          ctaURL,
          deepLink,
          availability,
          price,
          validFrom,
          validTo,
          booking,
          // The category browser opens the SAME popup as a slide CTA, so it needs
          // the same item lists — without these the menu/room list rendered as the
          // "เพิ่มสินค้า…" placeholder when entered from the category screen.
          menuItems[]{ name_th, name_en, price, "image": image.asset->url },
          "offerId": _id,
          orderItems[]{ name_th, name_en, price, "key": coalesce(refCode, _key), maxQty, sold, "image": image.asset->url },
          fulfillment,
          eventInfo
        }
      }
    `),

    // ── Notices (building updates — media with kind="notice") ─────────────────
    // Replaces the old buildingUpdate schema.
    // Notice content lives on the linked offer (title_th, description_th, etc.).
    sanityFetch(`
      *[
        _type == "media" &&
        kind == "notice" &&
        isActive == true &&
        "${projectId}" in projects[]._ref &&
        (!defined(expiresAt) || expiresAt > now())
      ] | order(_createdAt desc){
        title,
        // notices have no offer → altText is the ONLY English title they own
        "title_en": altText,
        tags,
        "subCategoryIds": subCategories,
        "url": coalesce(videoFile.asset->url, imageFile.asset->url),
        "posterImage": posterImage.asset->url,
        "offer": offer->{
          "slug": slug.current,
          title_th,
          title_en,
          category,
          subCategories,
          description_th
        }
      }
    `),

    // ── Unit Boards (split-flap price board — board.html) ─────────────────────
    // One doc per mode (rent/sale). perspective=published keeps drafts off air.
    sanityFetch(`
      *[
        _type == "unitBoard" &&
        project._ref == "${projectId}" &&
        isActive == true
      ] | order(_updatedAt desc){
        mode,
        "dataAsOf": _updatedAt,
        policy{ quota, superQ, bestQ, hotQ, negoQ, investQ, studioMin, b1Min, b2Min, b3Min, b4Min },
        "lineup": lineup[]->{ ${PROFILE_PROJECTION}, onBoardFirstAt, ${PHOTO_PROJECTION} },
        rows[]{ unitType, sizeSqm, floor, price, updatedAt, remarks[]{ text, tone } }
      }
    `),

    // ── Unit Profiles (Market Intelligence) — auto-selected board rows ────────
    // Airing gate is the `status` FIELD (docs are API-created as published with
    // status "candidate"): only team-reviewed "published" units qualify, and
    // only if fresh (checked within 30 days). Contact gate applied below.
    sanityFetch(`
      *[
        _type == "unitProfile" &&
        projectName in ${JSON.stringify(unitProjectNames)} &&
        status == "published" &&
        defined(lastCheckedAt) &&
        lastCheckedAt >= "${new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)}"
      ]{ ${PROFILE_PROJECTION}, ${PHOTO_PROJECTION} }
    `),

  ])

  // Group providers by their OFFERS' categories (offer.category is the single source
  // of truth — providers no longer carry their own category). A provider with offers
  // in several categories appears in each bucket, carrying only that bucket's offers.
  // Baked shape stays { category: [providers] } so the kiosk needs no changes.
  const providers = {}
  ;(rawProviders ?? []).forEach(p => {
    const seen = new Set()
    const offers = (p.offers ?? []).filter(o => {
      if (!o.slug || seen.has(o.slug)) return false
      seen.add(o.slug)
      return true
    })
    const byCat = {}
    offers.forEach(o => {
      if (!o.category) return
      if (!byCat[o.category]) byCat[o.category] = []
      byCat[o.category].push(o)
    })
    Object.keys(byCat).forEach(cat => {
      if (!providers[cat]) providers[cat] = []
      providers[cat].push({ ...p, offers: byCat[cat] })
    })
  })

  // GPU-envelope guardrail (CLAUDE.md "Kiosk GPU envelope"): playlist size is a
  // hardware budget, not just a content decision. The fleet broke fleet-wide at
  // 22 slides while every slot still composited (4805dcc); the player is gated
  // now, but each slide still costs decoded-image memory on 1080p Mali boxes.
  // 2026-08-15 real-box measurement (SD2603 8GB frozen-WebView109 at 24 slides;
  // the-room 4GB/4K at 21 slides): web-board slides cost little and don't
  // accumulate — so the budget counts IMAGE/VIDEO slides only, with a 30-slot
  // absolute backstop covering everything (we haven't measured past ~30).
  // Warn loudly — don't fail: airing content beats blocking a deploy at night,
  // and the warning names the box class so the reader knows WHY it matters.
  const SLIDE_BUDGET  = 24   // image + video slides (decoded-pixel eaters)
  const SLIDE_ABS_MAX = 30   // every slot incl. web boards
  // The projection calls it `mediaType` — `s.type` is always undefined, which
  // silently counted web boards as heavy (every building looked over budget).
  const heavySlides = (playlist ?? []).filter(s => s.mediaType !== 'web').length
  const totalSlides = playlist?.length ?? 0
  if (heavySlides > SLIDE_BUDGET || totalSlides > SLIDE_ABS_MAX) {
    console.warn(
      `\n  ⚠⚠ [${code}] playlist has ${heavySlides} image/video slides (${totalSlides} total) — over the ${SLIDE_BUDGET} image/video (or ${SLIDE_ABS_MAX} total) GPU budget` +
      `\n     ZC-H358S boxes half-paint images when decoded-image memory runs out.` +
      `\n     Trim the lineup or verify on a REAL box (beacon imgFails / up-resets) before airing.\n`)
  }

  // Write ../{code}/ — each project gets its own sibling directory (and its own GitHub repo).
  const outDir = join(__dirname, '..', code)
  mkdirSync(outDir, { recursive: true })
  const bakedBoardPaths = new Set()   // board pages this build wrote (web-board guard, below)
  const boardCardRows = new Map()     // /board-cards/... path → จำนวนห้อง (คำนวณเวลาออกอากาศ ด้านล่าง)

  // Category icons are referenced by the kiosk player (icons/*.svg) —
  // copy the folder for those projects so they aren't 404. Skip for others so
  // they don't get a spurious icons/ diff that redeploys them.
  const iconsDir = join(__dirname, 'icons')
  if (existsSync(iconsDir)) cpSync(iconsDir, join(outDir, 'icons'), { recursive: true })

  // ── Unit boards → board/{mode}/index.html ─────────────────────────────────
  // Newest-first ordering above means: if two boards share a mode, the most
  // recently updated one wins (and we warn).
  const bakedBoardModes = new Set()
  /* รายการห้องใน popup ของ offer บอร์ด (offer-board-<code>-<mode>[-<bed>]) สร้างจาก
     แถวชุดเดียวกับบอร์ดตอน build — ไม่อ่าน orderItems ที่เก็บไว้ใน offer อีก เพราะไม่มีใคร
     อัปเดตมันตามบอร์ด (ค้างที่ 11 ส.ค. ทุกตึก) ห้องที่อนุมัติจาก LINE ขึ้นบอร์ดแต่ไม่ขึ้น popup
     (L24-U391, พบ 5 ต.ค. 2569) · ห้องเข้ามาทางไหนก็ตาม บอร์ดกับ popup เห็นชุดเดียวกันเสมอ */
  const boardItems = new Map()
  const adUnits = []                  // ห้องมีรูป (เจ้าของเปิดให้แสดง) จากทุกโหมด → การ์ดบนหน้า listing ad
  const roomCards = []                // same rooms → one IG-story card each (room-cards.html)
  for (const b of unitBoards ?? []) {
    const mode = b.mode === 'sale' ? 'sale' : 'rent'
    if (bakedBoardModes.has(mode)) {
      console.warn(`  ⚠  duplicate ${mode} unitBoard for [${code}] — keeping the newest, skipping the rest`)
      continue
    }
    bakedBoardModes.add(mode)

    // Rows, in order of authority:
    //   1. lineup — the team-reviewed pick list published on the unitBoard doc
    //      (engine wrote it, humans adjusted, publish = approval; used verbatim
    //      minus expired/taken safety).
    //   2. auto  — policy-driven engine pick from published + contactable
    //      profiles (until a lineup exists).
    //   3. manual rows — legacy hand-typed rows.
    /* 'taken' ไม่ถูกกรองทิ้งอีกแล้ว — ห้องที่ปิดดีลต้องขึ้นจอเพื่อบอกว่าที่นี่มีดีลเกิดจริง
       แต่เกิน CLOSED_DAYS วันแล้วต้องหลุดเอง ไม่งั้นบอร์ดกลายเป็นสุสานดีลเก่า */
    /* ตัดห้องที่ทีม hide ออกจาก lineup ด้วย — เครื่องมือ (โหมดเลือกเอง) แสดงบอร์ด = lineup ลบ
       ห้อง hide · จอต้องตรงกัน ไม่งั้นลบในเครื่องมือแล้วยังโผล่บนจอ (พบ 2026-08-10) */
    /* ห้องที่เข้าบอร์ดล่าสุดขึ้นก่อนเสมอ ในแต่ละแบบห้อง — ทั้งสไลด์บอร์ดและ popup เมนู (ใช้แถวชุดนี้)
       เรียงตอน build จากวันที่เข้าบอร์ด (onBoardFirstAt) ไม่พึ่งลำดับใน lineup ที่ Save ใน Studio
       จัดใหม่ได้ทุกครั้ง · ห้องเก่าที่ไม่มีวันที่ = เก่าสุด คงลำดับเดิม (sort เสถียร) · ตัดสินใจ 5 ต.ค. 2569 */
    const BED_RANK = { studio: 0, '1bed': 1, '2bed': 2, '3bed': 3, '4bed': 4 }
    const lineup = (b.lineup ?? []).filter(p => p && p.status !== 'expired' && !closedTooLong(p) && !p.hideFromBoard)
      .sort((x, y) => (BED_RANK[x.bedType] ?? 9) - (BED_RANK[y.bedType] ?? 9)
        || String(y.onBoardFirstAt ?? '').localeCompare(String(x.onBoardFirstAt ?? '')))
    const contactable = (unitProfiles ?? []).filter(p => p.intent === mode && CONTACTABLE.has(p.refCode))
    const auto = selectWithPolicy(contactable, mode, b.policy ?? {})
    const source = lineup.length ? 'lineup' : auto.rows.length ? 'auto' : 'manual'
    /* ความคุ้มเทียบ "ราคาที่ควรเป็นของชั้นนั้น" ไม่ใช่เทียบเพื่อนร่วมชั้น — ชั้นที่มีห้องเดียว
       เคยคำนวณไม่ได้เลย และเปอร์เซ็นต์จากคนละชั้นเอามาแข่งกันไม่ได้เพราะฐานคนละตัว */
    const mm = unitProjectNames.map(n => MARKET.byBuilding[n]).find(Boolean)
    const valueOf = p => {
      if (!mm || p.pricePerSqm == null) return null
      const f = FLOOR_BY_REF.get(p.refCode)
      const ref = mode === 'rent' ? mm.rentRef : mm.saleRef
      const rf  = mode === 'rent' ? mm.refFloorRent : mm.refFloorSale
      const fp  = mode === 'rent' ? mm.fpRentOwn : mm.fpSale
      const exp = expectedPsqm(ref, fp, rf, f)
      const v = valueVsExpected(p.pricePerSqm, exp)
      return v == null ? null : Math.round(v * 100)
    }
    const withFloor = p => ({ ...profileToRow({ ...p, floorActual: FLOOR_BY_REF.get(p.refCode) }), valuePct: valueOf(p),
      ...(roomPhotos(p).length ? { photoCount: roomPhotos(p).length } : {}) })
    const rows = source === 'lineup' ? lineup.map(withFloor)
      : source === 'auto' ? auto.rows.map(withFloor)
      : (b.rows ?? []).map(r => ({
          type:    r.unitType,
          sqm:     r.sizeSqm,
          floor:   r.floor,
          updated: r.updatedAt,
          price:   r.price,
          remarks: (r.remarks ?? []).map(m => ({ text: m.text, tone: m.tone ?? 'white' })),
        }))
    console.log(`  board[${mode}]: ${source} (${rows.length} rows)`)
    if (source !== 'manual') {
      /* เมนูห้องใน popup เรียงแบบเดียวกับหน้าบอร์ด (board-cards-v2.html): ในแต่ละแบบห้อง
         ชั้นสูงอยู่บน · ชั้นเท่ากัน ราคาถูกก่อน · ไม่มีเลขชั้นใช้โซนแทน (ล่าง 5 · กลาง 15 · สูง 25)
         เดิมเรียงห้องใหม่สุดขึ้นก่อน → บอร์ดกับเมนูคนละลำดับ คนดูหาห้องไม่เจอ (4 พ.ย. 2569) */
      const ZONE_FLOOR = { low: 5, mid: 15, high: 25 }
      const floorKey = p => FLOOR_BY_REF.get(p.refCode) ?? ZONE_FLOOR[String(p.floorZone ?? '').toLowerCase()] ?? 15
      const picked = (source === 'lineup' ? lineup : auto.rows).filter(p => p?.refCode && p.priceTHB != null)
        .sort((x, y) => (BED_RANK[x.bedType] ?? 9) - (BED_RANK[y.bedType] ?? 9)
          || floorKey(y) - floorKey(x) || (x.priceTHB ?? 0) - (y.priceTHB ?? 0))
      const toItem = p => boardOrderItem({ ...p, floorActual: FLOOR_BY_REF.get(p.refCode) }, mode)
      for (const p of picked) {
        const ph = roomPhotos(p)
        if (!ph.length || p.dealStage === 'closed') continue   // ปิดดีลแล้วไม่ชวนดู
        const r = profileToRow({ ...p, floorActual: FLOOR_BY_REF.get(p.refCode) })
        // ห้องเดียวกันลงทั้งเช่าและขาย → ใบที่สองใช้รูปถัดไป ไม่ให้การ์ดติดกันเป็นรูปซ้ำ
        const dup = adUnits.filter(u => u.ref === r.ref).length
        adUnits.push({ ref: r.ref, mode, type: r.type, sqm: r.sqm, floorNo: r.floorNo, floor: r.floor, price: r.price,
          photo: ph[Math.min(dup, ph.length - 1)], _since: String(p.onBoardFirstAt ?? ''), _checked: String(p.lastCheckedAt ?? '') })
        // rent and sale of one unit = two cards (owner 2026-12-08: mirrors the IG / page posts)
        const c = p.card ?? {}
        roomCards.push({ ref: p.refCode, mode, type: p.bedType ?? null, sqm: p.sqm ?? null,
          floor: FLOOR_BY_REF.get(p.refCode) ?? null, price: p.priceTHB,
          h1: c.headline1 || null, h2: c.headline2 || null,
          hl: (c.highlights?.length ? c.highlights : (p.features ?? [])).filter(Boolean).slice(0, 3),
          photo: c.hero || ph[0], _since: String(p.onBoardFirstAt ?? '') })
      }
      /* เมนู เช่า/ขาย + popup หลังการ์ดห้อง = ห้องชุดเดียวกับการ์ดบนจอ (มีรูป + ยังไม่ปิดดีล)
         ห้องไม่มีรูปไม่ขึ้นที่ไหนบนจอแล้ว (owner 2026-12-14 ทาง A) · ROOM_CARDS_OFF = แบบเดิมทั้งรายการ */
      const menuPicks = ROOM_CARDS_OFF.has(code) ? picked
        : picked.filter(p => roomPhotos(p).length && p.dealStage !== 'closed')
      boardItems.set(`offer-board-${code}-${mode}`, menuPicks.map(toItem))
      const byBed = {}
      for (const p of menuPicks) (byBed[p.bedType] ??= []).push(p)
      for (const [bed, list] of Object.entries(byBed))
        boardItems.set(`offer-board-${code}-${mode}-${BED_SLUG[bed] ?? bed}`, list.map(toItem))
    }
    if (source === 'auto') auto.warnings.forEach(w => console.log(`    ⚠ ${w}`))

    const boardData = {
      project:  title,
      mode,
      dataAsOf: (source === 'manual'
        ? (b.dataAsOf ?? '').slice(0, 10)
        : (source === 'lineup' ? lineup : auto.rows).map(p => p.lastCheckedAt).filter(Boolean).sort().at(-1)),
      rows,
      tap: useCardsV2(code) && !BOARD_TAP_OFF.has(code),
    }
    // Same deterministic-rev idea as the player bake: identical content →
    // identical file → no git diff → no redeploy.
    boardData.rev = createHash('sha1').update(JSON.stringify(boardData)).digest('hex').slice(0, 8)
    const boardHtml = boardTemplate.replace(
      '</head>',
      `<script>/* baked by build.mjs — rev ${boardData.rev} */\nwindow.__BOARD__ = ${JSON.stringify(boardData)};\n</script>\n</head>`
    )
    const boardDir = join(outDir, 'board', mode)
    mkdirSync(boardDir, { recursive: true })
    writeFileSync(join(boardDir, 'index.html'), boardHtml, 'utf8')
    if (rows.length) bakedBoardPaths.add(`/board/${mode}/`)

    const cardsTpl = useCardsV2(code) ? cardsTemplateV2 : cardsTemplate
    const cardsHtml = cardsTpl.replace(
      '</head>',
      `<script>/* baked by build.mjs — rev ${boardData.rev} */\nwindow.__BOARD__ = ${JSON.stringify(boardData)};\n</script>\n</head>`
    )
    const cardsDir = join(outDir, 'board-cards', mode)
    mkdirSync(cardsDir, { recursive: true })
    writeFileSync(join(cardsDir, 'index.html'), cardsHtml, 'utf8')
    if (rows.length) { bakedBoardPaths.add(`/board-cards/${mode}/`); boardCardRows.set(`/board-cards/${mode}/`, rows.length) }

    /* หน้าแยกตามชนิดห้อง — สไลด์ละชนิด คนที่หา 1 นอนไม่ต้องรอดู 3 นอนผ่านไป
       ชนิดที่มีไม่ถึง SEG_MIN ห้องไม่ได้หน้าของตัวเอง เพราะสไลด์หนึ่งใบกินเวลา
       ออกอากาศเท่ากันหมดไม่ว่าจะมีการ์ด 1 ใบหรือ 7 ใบ — 28 วินาทีเพื่อโชว์ห้องเดียว
       คือการเบียดเวลาของคอนเทนต์ที่ผู้ประกอบการจ่ายเงินซื้อ */
    const bySeg = {}
    for (const r of rows) (bySeg[r.type] ??= []).push(r)
    const segsMade = []
    for (const [seg, segRows] of Object.entries(bySeg)) {
      if (segRows.length < SEG_MIN) continue
      const segData = { ...boardData, rows: segRows, segment: seg }
      segData.rev = createHash('sha1').update(JSON.stringify(segData)).digest('hex').slice(0, 8)
      const slug = seg.toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '')
      const dir = join(outDir, 'board-cards', mode, slug)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'index.html'), cardsTpl.replace('</head>',
        `<script>/* baked by build.mjs — rev ${segData.rev} */\nwindow.__BOARD__ = ${JSON.stringify(segData)};\n</script>\n</head>`), 'utf8')
      segsMade.push(`${slug}:${segRows.length}`)
      bakedBoardPaths.add(`/board-cards/${mode}/${slug}/`); boardCardRows.set(`/board-cards/${mode}/${slug}/`, segRows.length)
    }
    console.log(`  board-cards[${mode}]${useCardsV2(code) ? ' (v2)' : ' (v1)'}: รวม ${rows.length} · แยกชนิด ${segsMade.join(' ') || '— (ไม่มีชนิดไหนถึง ' + SEG_MIN + ' ห้อง)'}`)
  }

  // ── Listing ad → board-cards/ad/index.html (เฉพาะตึกที่พร้อม — ดูเงื่อนไขที่ adAssets) ──
  let adModes = null
  const roomCardsOn = !ROOM_CARDS_OFF.has(code)
  // room cards replace the listing ad too — it fronted the boards that are now gone
  const adA = roomCardsOn || BOARD_AD_OFF.has(code) || BOARD_TAP_OFF.has(code) ? null : adAssets(code)
  if (adA && adUnits.length >= AD_MIN_UNITS) {
    // ห้องที่เข้าบอร์ดล่าสุดขึ้นก่อน · เพดาน 8 ใบ (ตรงกับเทมเพลต)
    adUnits.sort((x, y) => y._since.localeCompare(x._since))
    const adData = {
      ad: true, project: title, hero: adA.hero, logo: adA.logo,
      dataAsOf: adUnits.map(u => u._checked).filter(Boolean).sort().at(-1) ?? '',
      tap: true,
      units: adUnits.slice(0, 8).map(({ _since, _checked, ...u }) => u),
    }
    adData.rev = createHash('sha1').update(JSON.stringify(adData)).digest('hex').slice(0, 8)
    const adDir = join(outDir, 'board-cards', 'ad')
    mkdirSync(adDir, { recursive: true })
    writeFileSync(join(adDir, 'index.html'), adTemplate.replace('</head>',
      `<script>/* baked by build.mjs — rev ${adData.rev} */\nwindow.__BOARD__ = ${JSON.stringify(adData)};\n</script>\n</head>`), 'utf8')
    copyFileSync(join(adA.dir, adA.hero), join(adDir, adA.hero))
    copyFileSync(join(adA.dir, adA.logo), join(adDir, adA.logo))
    bakedBoardPaths.add('/board-cards/ad/')
    // ปุ่ม RENT UNITS / SALE UNITS + การ์ดที่แตะ เปิด popup ของ offer บอร์ดรวมของโหมดนั้น
    const adOffers = await sanityFetch(
      `*[_type == "offer" && _id in ${JSON.stringify(['rent', 'sale'].map(m => `offer-board-${code}-${m}`))} && status == true]{
         _id, "slug": slug.current, title_th, title_en, ctaType }`)
    adModes = {}
    for (const m of ['rent', 'sale']) {
      const id = `offer-board-${code}-${m}`
      const o = (adOffers ?? []).find(x => x._id === id)
      const items = boardItems.get(id)
      if (!o || !items?.length) continue
      adModes[m] = { offerSlug: o.slug ?? id, category: m === 'rent' ? 'forRent' : 'forSale',
        title_th: o.title_th ?? null, title_en: o.title_en ?? null, ctaType: o.ctaType ?? 'order', orderItems: items }
    }
    if (!Object.keys(adModes).length) adModes = null
    console.log(`  board-ad: ${adData.units.length} การ์ด (ห้องมีรูป ${adUnits.length}) · โหมด ${adModes ? Object.keys(adModes).join('+') : '— (ไม่มี offer บอร์ดรวม → ไม่ออกอากาศ)'}`)
  } else if (adA) {
    console.log(`  board-ad: ข้าม — ห้องมีรูป ${adUnits.length} (ต้อง ≥ ${AD_MIN_UNITS})`)
  }

  // ── Room cards → board-cards/rooms/index.html (replaces every board slide) ──
  // Lives under /board-cards/ on purpose: the player's card-tap path and the
  // web-board guard below both key on that prefix.
  let roomModes = null
  let reelSeconds = null
  if (roomCardsOn && roomCards.length) {
    roomCards.sort((x, y) => y._since.localeCompare(x._since))   // newest on the board first
    const site = await sanityFetch(`*[_type == "projectSite" && projectEn in ${JSON.stringify(unitProjectNames)} && defined(logoOnDark.asset)][0]{ "url": logoOnDark.asset->url }`)
    const logo = site?.url ? `${site.url}?h=240` : null
    if (!logo) console.warn(`  ⚠ room-cards: ไม่มีโลโก้ขาว (projectSite.logoOnDark) ของ ${title} ใน Sanity — การ์ดจะแสดงชื่อตึกแทน`)
    const rcData = {
      project: title, logo, line: ROOM_CARD_LINE[code] ?? '', tap: true,
      units: roomCards.map(({ _since, ...u }) => u),
    }
    rcData.rev = createHash('sha1').update(JSON.stringify(rcData)).digest('hex').slice(0, 8)
    const rcDir = join(outDir, 'board-cards', 'rooms')
    mkdirSync(rcDir, { recursive: true })
    const copy = REEL_ON.has(code) ? reelCopy(code) : null
    const live = new Map(roomCards.map(u => [`${u.ref}|${u.mode}`, u]))
    const reelUnits = (copy?.units ?? []).filter(c => live.has(`${c.ref}|${c.mode}`) && c.scenes?.length)
      .map(c => ({ ref: c.ref, mode: c.mode, price: live.get(`${c.ref}|${c.mode}`).price, facts: c.facts, th: c.th, scenes: c.scenes }))
    if (copy && reelUnits.length) {
      const groups = ['rent', 'sale'].map(m => ({ mode: m, ...(copy.groups?.[m] ?? {}), units: reelUnits.filter(u => u.mode === m) }))
        .filter(g => g.units.length)
      const reelData = { project: title, logo, tap: true, groups }
      reelData.rev = createHash('sha1').update(JSON.stringify(reelData)).digest('hex').slice(0, 8)
      writeFileSync(join(rcDir, 'index.html'), reelTemplate.replace('</head>',
        `<script>/* baked by build.mjs — rev ${reelData.rev} */\nwindow.__BOARD__ = ${JSON.stringify(reelData)};\n</script>\n</head>`), 'utf8')
      // one full pass: opener 4.5 s per mode, 1.8 s black between modes and between rooms,
      // per room 6 s summary + 4.2 s per photo page + 5 s price card
      reelSeconds = groups.reduce((t, g, gi) => t + (gi ? 1.8 : 0) + 4.5 +
        g.units.reduce((a, u, n) => a + (n ? 1.8 : 0) + 6 + 4.2 * (u.scenes.length - 1) + 5, 0), 0)
      const missing = roomCards.filter(u => !reelUnits.some(r => r.ref === u.ref && r.mode === u.mode)).map(u => `${u.ref}/${u.mode}`)
      console.log(`  room-reel: ${reelUnits.length} ห้อง · ${Math.round(reelSeconds)} วิ${missing.length ? ` · ไม่มีในไฟล์ reel (ไม่ออก): ${missing.join(' ')}` : ''}`)
    } else {
      if (REEL_ON.has(code)) console.warn(`  ⚠ room-reel: ${code} เปิด reel แต่ไม่มีไฟล์ img/room-reel/${code}.json หรือไม่มีห้องตรงกัน — ใช้การ์ดห้องแบบเดิม`)
      writeFileSync(join(rcDir, 'index.html'), roomCardsTemplate.replace('</head>',
        `<script>/* baked by build.mjs — rev ${rcData.rev} */\nwindow.__BOARD__ = ${JSON.stringify(rcData)};\n</script>\n</head>`), 'utf8')
    }
    bakedBoardPaths.add('/board-cards/rooms/')
    // the popup behind a card = that mode's board offer, rooms from the board rows
    // some buildings (S39) only have per-bed board offers (…-rent-1bed) — borrow the
    // first one's slug/CTA; the popup still lists every room of the mode
    const rcOffers = await sanityFetch(
      `*[_type == "offer" && string::startsWith(_id, "offer-board-${code}-") && status == true] | order(_id asc){
         _id, "slug": slug.current, title_th, title_en, ctaType }`)
    roomModes = {}
    for (const m of ['rent', 'sale']) {
      const id = `offer-board-${code}-${m}`
      const o = (rcOffers ?? []).find(x => x._id === id) ?? (rcOffers ?? []).find(x => x._id.startsWith(`${id}-`))
      const items = boardItems.get(id)
      if (!o || !items?.length) continue
      roomModes[m] = { offerSlug: o.slug ?? id, category: m === 'rent' ? 'forRent' : 'forSale',
        title_th: o.title_th ?? null, title_en: o.title_en ?? null, ctaType: o.ctaType ?? 'order', orderItems: items }
    }
    if (!Object.keys(roomModes).length) roomModes = null
    const n = { rent: roomCards.filter(u => u.mode === 'rent').length, sale: roomCards.filter(u => u.mode === 'sale').length }
    console.log(`  room-cards: ${roomCards.length} การ์ด (เช่า ${n.rent} · ขาย ${n.sale}) · โหมด ${roomModes ? Object.keys(roomModes).join('+') : '— (ไม่มี offer บอร์ด → ไม่ออกอากาศ)'}`)
  } else if (roomCardsOn) {
    console.log('  room-cards: ไม่มีห้องที่มีรูป — ไม่มีสไลด์ห้อง (บอร์ดเดิมถูกถอดทั้งหมด)')
  }

  // Web-board guard — a web slide may only air if the page it embeds was BAKED
  // by this very build (/board/{mode}/, /board-cards/{mode}/, /board-cards/{mode}/{seg}/).
  // Otherwise Netlify's `/* → /index.html` catch-all answers the slide's <iframe>
  // with the FULL PLAYER: a player nested inside the player — doubled header, two
  // clocks, two tickers. Hit the whole fleet on 2026-09-16 when purge-market-docs
  // emptied every board (0 rows → no per-type pages) while 31 Sanity web slides
  // kept pointing at them. A board with 0 rows counts as not baked: an empty
  // board is not worth a 28-second slot either.
  const BOARD_PATH_RE = /^\/(board|board-cards)(\/|$)/
  const normPath = p => p.replace(/index\.html$/, '').replace(/\/+$/, '') + '/'
  const droppedBoardSlides = []
  // popup ของ offer บอร์ด = แถวของบอร์ด (ดู boardItems ด้านบน)
  let boardItemSwaps = 0
  const useBoardItems = o => {
    const id = String(o?.offerId ?? '').replace(/^drafts\./, '')
    if (!id.startsWith('offer-board-') || !boardItems.has(id)) return
    o.orderItems = boardItems.get(id); boardItemSwaps++
  }
  ;(playlist ?? []).forEach(useBoardItems)
  ;(rawProviders ?? []).forEach(p => (p.offers ?? []).forEach(useBoardItems))
  if (boardItemSwaps) console.log(`  board offers: รายการห้องใน popup จากบอร์ด ${boardItemSwaps} จุด`)
  /* ทาง A (2026-12-14): offer บอร์ดที่ไม่เหลือห้องมีรูปเลย (เช่น เช่า 3 นอน) หรือไม่มีแถวบอร์ดให้
     เติม (orderItems ใน offer = ของค้างเก่า) ออกจากเมนู · provider ที่ไม่เหลือ offer ออกด้วย
     ไม่งั้นเมนูโชว์การ์ดผู้ให้บริการเปล่า ๆ */
  if (roomCardsOn) {
    let pruned = 0
    for (const cat of Object.keys(providers)) {
      providers[cat] = providers[cat].map(p => {
        const offers = (p.offers ?? []).filter(o => {
          const id = String(o?.offerId ?? '').replace(/^drafts\./, '')
          if (!id.startsWith('offer-board-')) return true
          const keep = boardItems.has(id) && boardItems.get(id).length > 0
          if (!keep) pruned++
          return keep
        })
        return offers.length === (p.offers ?? []).length ? p : { ...p, offers, _prunedAll: !offers.length }
      }).filter(p => !p._prunedAll)
      if (!providers[cat].length) delete providers[cat]
    }
    if (pruned) console.log(`  board offers: ถอดรายการห้องที่ไม่มีห้องมีรูปออกจากเมนู ${pruned} รายการ`)
  }
  /* สไลด์ listing ad — สร้างตอน build จากสไลด์บอร์ดใบแรกของตึก (ยืมร้าน/ช่องทางติดต่อ) ไม่ต้องมี
     media/playlistItem ใน Sanity · วางไว้หน้าสไลด์บอร์ดใบนั้น · player อ่าน adModes → ปุ่มสองโหมด */
  if (adModes && Array.isArray(playlist)) {
    const at = playlist.findIndex(s => (s.mediaType ?? s.type) === 'web' && String(s?.offerId ?? '').startsWith(`offer-board-${code}-`))
    const base = playlist[at]
    let origin = ''
    try { origin = new URL(base?.webUrl ?? base?.url).origin } catch {}
    if (base && origin) {
      const first = adModes.rent ?? adModes.sale
      playlist.splice(at, 0, {
        ...base,
        title: `Listing ad — ${title}`, title_en: `Listing ad — ${title}`,
        url: `${origin}/board-cards/ad/`,
        mediaId: `media-board-${code}-ad`,
        eyebrow: null, sub_th: null, sub_en: null,
        offerId: null, offerSlug: first.offerSlug, orderItems: first.orderItems,
        category: first.category, ctaType: first.ctaType, ctaLabel: null, ctaType2: null, ctaLabel2: null,
        displayDuration: null, imageDurationOverride: null,
        defaultDuration: AD_SECONDS, defaultImageDuration: AD_SECONDS,
        adModes,
      })
      console.log(`  board-ad: สไลด์ออกอากาศ ${AD_SECONDS} วิ หน้า "${base.title ?? 'board'}"`)
    }
  }
  /* Room cards — ONE synthetic slide where the first board slide was (it borrows that
     slide's provider/contact, like the listing ad), then EVERY board slide of ours
     leaves the playlist. No photo room = no room slide, boards still leave. */
  if (roomCardsOn && Array.isArray(playlist)) {
    const boardUrl = s => {
      if ((s.mediaType ?? s.type) !== 'web') return null
      let u; try { u = new URL(s.webUrl ?? s.url) } catch { return null }
      const ours = (u.hostname.endsWith('.netlify.app') && u.hostname.split('.')[0] === code) || u.hostname === siteHost ||
                   u.hostname === 'player.aquamx.local'
      return ours && BOARD_PATH_RE.test(u.pathname) ? u : null
    }
    const at = playlist.findIndex(s => boardUrl(s))
    const base = at >= 0 ? playlist[at] : null
    let rcSlide = null
    if (base && roomModes) {
      const first = roomModes.rent ?? roomModes.sale
      rcSlide = {
        ...base,
        title: `Rooms — ${title}`, title_en: `Rooms — ${title}`,
        url: `${boardUrl(base).origin}/board-cards/rooms/`,
        mediaId: `media-board-${code}-rooms`,
        eyebrow: null, sub_th: null, sub_en: null,
        offerId: null, offerSlug: first.offerSlug, orderItems: first.orderItems,
        category: first.category, ctaType: first.ctaType, ctaLabel: null, ctaType2: null, ctaLabel2: null,
        displayDuration: null, imageDurationOverride: null,
        // every card once per pass (15 s floor, same as the boards)
        defaultDuration: reelSeconds ? Math.ceil(reelSeconds) : Math.max(15, roomCards.length * ROOM_SECONDS),
        defaultImageDuration: reelSeconds ? Math.ceil(reelSeconds) : Math.max(15, roomCards.length * ROOM_SECONDS),
        adModes: roomModes, roomCards: true,
      }
    }
    const before = playlist.length
    for (let k = playlist.length - 1; k >= 0; k--) if (boardUrl(playlist[k])) playlist.splice(k, 1)
    const gone = before - playlist.length
    if (rcSlide) playlist.splice(Math.min(at, playlist.length), 0, rcSlide)
    console.log(`  room-cards: ถอดสไลด์บอร์ด ${gone} ใบ · ${rcSlide ? `สไลด์ห้อง 1 ใบ ${rcSlide.defaultDuration} วิ` : 'ไม่มีสไลด์ห้อง'}`)
  }
  const airablePlaylist = (playlist ?? []).filter(s => {
    const href = s.webUrl ?? s.url
    if ((s.mediaType ?? s.type) !== 'web' || !href) return true
    let u; try { u = new URL(href) } catch { return true }
    if (!BOARD_PATH_RE.test(u.pathname)) return true
    const ours = (u.hostname.endsWith('.netlify.app') && u.hostname.split('.')[0] === code) || u.hostname === siteHost ||
                 u.hostname === 'player.aquamx.local'
    if (!ours) return true
    if (bakedBoardPaths.has(normPath(u.pathname))) return true
    droppedBoardSlides.push(`${s.title ?? s.kind ?? 'web'} → ${u.pathname}`)
    return false
  })
  /* เวลาออกอากาศของสไลด์บอร์ดการ์ด = จำนวนหน้าจริง × เวลาต่อหน้า (ขั้นต่ำ 15 วิ)
     เดิมตั้งตายตัวใน media.defaultImageDuration ตอน seed (หน้า × 28 วิ ของรอบ 4 ภาษาเดิม)
     → จำนวนห้องเปลี่ยนแล้วไม่ตาม: ห้องเดียวค้าง 84 วิ, 2 หน้าวนซ้ำ 3–4 รอบ
     คิดใหม่ทุก build จากหน้าที่ bake จริง · ถ้าทีมตั้ง displayDuration ใน playlist ไว้ = ทีมชนะ
     ต้องตรงกับเทมเพลต: v2 เปลี่ยนหน้าทุก 10 วิ (PAGE_MS) · v1 หน้าละ 4 ภาษา × 7 วิ = 28 วิ
     เพดาน 21 ห้อง ÷ 7 ใบต่อหน้า = 3 หน้า (เท่ากับ rows.slice(0, 21) ในเทมเพลต) */
  const BOARD_MIN_S = 15
  const pageSec = useCardsV2(code) ? 10 : 28
  let boardTimed = 0
  for (const s of airablePlaylist) {
    const href = s.webUrl ?? s.url
    if ((s.mediaType ?? s.type) !== 'web' || !href || s.displayDuration != null || s.imageDurationOverride != null) continue
    let u; try { u = new URL(href) } catch { continue }
    const ours = (u.hostname.endsWith('.netlify.app') && u.hostname.split('.')[0] === code) || u.hostname === siteHost || u.hostname === 'player.aquamx.local'
    const n = ours && boardCardRows.get(normPath(u.pathname))
    if (!n) continue
    const pages = Math.ceil(Math.min(n, 21) / 7)
    const secs = Math.max(BOARD_MIN_S, pages * pageSec)
    s.defaultDuration = s.defaultImageDuration = secs
    boardTimed++
  }
  if (boardTimed) console.log(`  board airtime: ${boardTimed} สไลด์ = หน้า × ${pageSec} วิ (ขั้นต่ำ ${BOARD_MIN_S})`)
  if (droppedBoardSlides.length) {
    console.warn(`  ⚠  [${code}] ${droppedBoardSlides.length} web-board slide(s) dropped — page not baked this build (board empty?):`)
    droppedBoardSlides.forEach(d => console.warn(`       · ${d}`))
  }

  // Assemble the baked data object
  const baked = {
    projectCode:    code,
    projectTitle:   title,
    playlist:       airablePlaylist,
    providers,
    notices:        notices             ?? [],   // replaces 'updates' — kiosk HTML needs update
    categoryConfig: globalCategoryConfig ?? null,
  }
  // Content revision hash — deterministic. Identical resolved content → identical
  // hash → identical index.html → no git diff → that project's Netlify site is NOT
  // rebuilt. Replaces the old run-time `builtAt` timestamp, which made every build
  // differ and forced ALL projects to redeploy on any single Sanity change.
  baked.rev = createHash('sha1').update(JSON.stringify(baked)).digest('hex').slice(0, 8)

  // Inject baked data as an inline <script> just before </head>.
  // Also inject the real Sanity token (which is intentionally left blank in the template).
  const injectedHtml = templateHtml
    .replace(
      "SANITY_TOKEN:      '',",
      `SANITY_TOKEN:      '${SANITY_TOKEN}',`
    )
    .replace(
      '</head>',
      `<script>/* baked by build.mjs — rev ${baked.rev} */\nwindow.__BAKED__ = ${JSON.stringify(baked)};\n</script>\n</head>`
    )

  // Write ../{code}/index.html — AFTER the boards above, so the web-board guard knows what was baked.
  writeFileSync(join(outDir, 'index.html'), injectedHtml, 'utf8')
  writeFileSync(join(outDir, 'sw.js'),     swSource,     'utf8')
  // _headers: Netlify reads this from the publish directory unconditionally.
  // More reliable than netlify.toml when the site uses a repo subdirectory as publish dir.
  writeFileSync(
    join(outDir, '_headers'),
    `/index.html\n  Cache-Control: no-cache, no-store, must-revalidate\n  Pragma: no-cache\n  Expires: 0\n` +
    `/board/*\n  Cache-Control: no-cache, no-store, must-revalidate\n  Pragma: no-cache\n  Expires: 0\n` +
    `/board-cards/*\n  Cache-Control: no-cache, no-store, must-revalidate\n  Pragma: no-cache\n  Expires: 0\n`,
    'utf8'
  )

  writeFileSync(
    join(outDir, 'netlify.toml'),
    // Cache-Control headers for index.html: force Yodeck / CDN to never serve a stale copy.
    // The SPA redirect rule catches all paths and serves index.html.
    `[build]\n  publish = "."\n\n` +
    `[[headers]]\n  for = "/index.html"\n  [headers.values]\n` +
    `    Cache-Control = "no-cache, no-store, must-revalidate"\n` +
    `    Pragma        = "no-cache"\n` +
    `    Expires       = "0"\n\n` +
    `[[headers]]\n  for = "/board/*"\n  [headers.values]\n` +
    `    Cache-Control = "no-cache, no-store, must-revalidate"\n` +
    `    Pragma        = "no-cache"\n` +
    `    Expires       = "0"\n\n` +
    `[[headers]]\n  for = "/board-cards/*"\n  [headers.values]\n` +
    `    Cache-Control = "no-cache, no-store, must-revalidate"\n` +
    `    Pragma        = "no-cache"\n` +
    `    Expires       = "0"\n\n` +
    // A MISSING board page must 404, not fall into the player catch-all below —
    // a web slide embedding the player = player-inside-player (2026-09-16 fleet incident).
    `[[redirects]]\n  from = "/board/*"\n  to   = "/404.html"\n  status = 404\n\n` +
    `[[redirects]]\n  from = "/board-cards/*"\n  to   = "/404.html"\n  status = 404\n\n` +
    `[[redirects]]\n  from = "/*"\n  to   = "/index.html"\n  status = 200\n`,
    'utf8'
  )

  writeFileSync(join(outDir, '404.html'),
    `<!doctype html><meta charset="utf-8"><title>404</title><body style="margin:0;background:#0b1526"></body>`, 'utf8')

  console.log(
    `  ✓  ../${code}/index.html` +
    `  (playlist: ${airablePlaylist.length}, providers: ${rawProviders?.length ?? 0}, notices: ${notices?.length ?? 0}, boards: ${[...bakedBoardModes].join('+') || 'none'})`
  )

  // ── Virtual site: remember this build; published after the loop (see below) ──
  builtHtml[code] = injectedHtml
  if (project.virtualSite?.enabled) {
    vsitePublish.push({ code, projectId, title, rev: baked.rev, from: project.virtualSite.playerFrom || null })
  }
}

// ── Virtual site: publish the baked player privately instead of to a public Netlify site ──
// app.aquamx.co.th stores the HTML (Firestore) and serves it at /v/{code}/screen only to a
// phone holding a live one-time token (LINE login + lobby-sticker scan). The sibling
// ../{code}/ folder is still written above, but rebuild.yml has no repo mapping for it,
// so nothing public is deployed. Needs VIRTUAL_SITE_PUBLISH_KEY (same value as the
// Netlify env of aquamx-handoff); without it we only warn, never fail the fleet build.
// virtualSite.playerFrom = show another (active) project's player under this code — demo
// for buildings that have no shops/offers of their own yet.
function inlineIcons(html) {
  if (!html) return html
  const dir = join(__dirname, 'icons')
  return html.replace(/src="icons\/([\w-]+\.svg)"/g, (m, file) => {
    const f = join(dir, file)
    if (!existsSync(f)) return m
    return `src="data:image/svg+xml;base64,${readFileSync(f).toString('base64')}"`
  })
}

if (vsitePublish.length) {
  const publishUrl = process.env.VIRTUAL_SITE_PUBLISH_URL || 'https://app.aquamx.co.th/api/virtual-site/publish'
  const publishKey = process.env.VIRTUAL_SITE_PUBLISH_KEY || ''
  for (const { code, projectId, title, rev, from } of vsitePublish) {
    if (!publishKey) {
      console.warn(`  ⚠  [${code}] virtual site enabled but VIRTUAL_SITE_PUBLISH_KEY is not set — player NOT published`)
      continue
    }
    const srcCode = from || code
    // The private player is served from app.aquamx.co.th/v/{code}/screen, where the sibling
    // icons/ folder of the Netlify deploy does not exist → inline the category icons.
    const html = inlineIcons(builtHtml[srcCode])
    if (!html) {
      console.warn(`  ⚠  [${code}] virtual site playerFrom "${srcCode}" was not built (inactive or missing) — player NOT published`)
      continue
    }
    try {
      const r = await fetch(publishUrl, {
        method:  'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${publishKey}` },
        body:    JSON.stringify({ code, projectId, title, rev, html }),
      })
      if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
      console.log(`  ✓  [${code}] virtual site player published to ${new URL(publishUrl).host}` +
        (from ? ` (player of ${srcCode})` : '') + ` (${(html.length / 1024).toFixed(0)} KB)`)
    } catch (e) {
      console.warn(`  ⚠  [${code}] virtual site publish failed: ${e.message}`)
    }
  }
}

console.log('\nBuild complete.')
console.log('\nNext steps:')
console.log('  • Push each deploy/{code}/ folder to its own GitHub repo (or branch)')
console.log('  • Link each Netlify site to that repo / folder')
console.log('  • Re-run "node build.mjs" after updating content in Sanity')
