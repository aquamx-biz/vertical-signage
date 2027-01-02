import { defineField, defineType } from 'sanity'

/**
 * Unit Profile — ห้องคัดขึ้นบอร์ด/เว็บ (public-safe: ไม่มี contact, ชั้นจริงอยู่ใน unitSource)
 *
 * สร้างจาก pipeline ด้วย fingerprint (ประเภท·ตร.ม.·ชั้น) ยุบข้าม 6 portals
 * _id: unitProfile-<refCode>-<intent> — หนึ่ง doc ต่อ (ห้อง × เช่า/ขาย)
 *
 * Workflow: candidate → ทีม verify → published → ขึ้นบอร์ด/เว็บ → taken/expired
 * ห้องเดียวกันดู contact สำหรับ co-broke ได้ที่ workspace Internal (unitSource, refCode เดียวกัน)
 */
export default defineType({
  name:  'unitProfile',
  title: 'Unit Profile',
  type:  'document',

  fields: [
    defineField({ name: 'refCode', title: 'Ref Code', type: 'string', validation: R => R.required() }),
    defineField({ name: 'project', title: 'Project', type: 'reference', to: [{ type: 'projectSite' }] }),
    defineField({ name: 'projectName', title: 'Project Name', type: 'string' }),
    defineField({ name: 'intent', title: 'Intent', type: 'string', options: { list: ['rent', 'sale'] } }),
    defineField({ name: 'bedType', title: 'Bed Type', type: 'string', options: { list: [
      { title: 'Studio', value: 'studio' }, { title: '1 Bed', value: '1bed' },
      { title: '2 Bed', value: '2bed' }, { title: '3 Bed', value: '3bed' },
      { title: '4 Bed+ / Penthouse', value: '4bed' },
    ] } }),
    defineField({ name: 'sqm', title: 'Size (sqm)', type: 'number' }),
    defineField({ name: 'bath', title: 'Bathrooms · ห้องน้ำ', type: 'number',
      description: 'จำนวนห้องน้ำ — เก็บจาก portal ที่ส่งมา (DotProperty/PropertyScout) · ว่าง = portal ไม่ระบุ' }),
    defineField({ name: 'floorZone', title: 'Floor Zone', type: 'string', options: { list: ['low', 'mid', 'high'] },
      description: 'public เห็นแค่ zone — ชั้นจริงอยู่ใน unitSource (workspace Internal)' }),
    defineField({ name: 'priceTHB', title: 'Price ฿ (ต่ำสุดที่พบ)', type: 'number' }),
    defineField({ name: 'pricePerSqm', title: '฿/sqm', type: 'number' }),
    defineField({ name: 'vsFloorPct', title: 'vs Floor Avg %', type: 'number', description: 'ติดลบ = ถูกกว่าค่าเฉลี่ยชั้นเดียวกัน' }),
    defineField({ name: 'vsZonePct', title: 'vs Zone Avg %', type: 'number' }),
    defineField({ name: 'vsBuildingPct', title: 'vs Building Avg %', type: 'number' }),
    defineField({ name: 'dealTier', title: 'Deal Tier', type: 'string', options: { list: ['super', 'best', 'good'] },
      description: 'super = ถูกกว่าชั้น ≥10% · best = 0-10% · good = ถูกกว่าโซน >10%' }),
    defineField({ name: 'hotDeal', title: 'Hot (agent ≥2 แข่ง)', type: 'boolean' }),
    defineField({ name: 'goodInvest', title: 'Good Invest (dual + yield > avg+1.5)', type: 'boolean' }),
    defineField({ name: 'negotiable', title: 'Negotiable (≥3 portals + ราคาต่าง ≥5%)', type: 'boolean' }),
    defineField({ name: 'yieldPct', title: 'Yield %/yr', type: 'number' }),
    defineField({ name: 'spreadPct', title: 'Spread % (ราคาต่างข้าม portal)', type: 'number' }),
    defineField({ name: 'nListings', title: 'N Listings', type: 'number' }),
    defineField({ name: 'nPortals', title: 'N Portals', type: 'number' }),
    defineField({ name: 'postedByOwner', title: 'Posted by Owner', type: 'boolean' }),
    defineField({ name: 'listedWithUs', title: 'Listed with aquamx', type: 'boolean', readOnly: true,
      description: 'Set by the system when an owner lists this room with us (LINE / Full Service). Only these rooms are opened to Google and AI search; scraped ads stay hidden.' }),
    defineField({ name: 'dualListed', title: 'Dual Listed (เช่า+ขาย)', type: 'boolean' }),
    // Photos — written by the LINE owner flow (lib/line-owner putOnBoard) and the team; were in the
    // data but not in the schema, so Studio hid them and the MCP refused to write them (31 Oct 2026).
    defineField({ name: 'photos', title: 'Photos', type: 'array', of: [{ type: 'image' }], options: { layout: 'grid' } }),
    defineField({ name: 'photosPublic', title: 'Photos public (owner sent / allowed)', type: 'boolean',
      description: 'Only these photos may show on the public unit page (/u/<ref>) and screens.' }),
    defineField({ name: 'photosSource', title: 'Photos source', type: 'string' }),
    defineField({ name: 'photosCount', title: 'Photos count', type: 'number' }),
    // Owner's own pet permission for this unit (building rule is projectSite.petPolicy). Unknown = do not offer to pet seekers; ask the owner.
    defineField({ name: 'ownerPetPolicy', title: 'Owner allows pets', type: 'string', initialValue: 'unknown',
      options: { list: [{ title: 'Allowed', value: 'allowed' }, { title: 'Not allowed', value: 'notAllowed' }, { title: 'Unknown', value: 'unknown' }], layout: 'radio', direction: 'horizontal' } }),
    defineField({ name: 'ownerPetNote', title: 'Owner pet note', type: 'string', description: 'e.g. "cat only, extra deposit" + source' }),
    // Rent units: the listed price is for a 1-year lease. Owners are asked whether they accept shorter leases and at what rent,
    // so seekers who want under 12 months can be matched (Sakchai 17 Dec 2026).
    defineField({ name: 'shortLeasePolicy', title: 'Owner accepts leases under 1 year', type: 'string', initialValue: 'unknown',
      hidden: ({ document }) => document?.intent === 'sale',
      options: { list: [{ title: 'Yes', value: 'yes' }, { title: 'No (1 year only)', value: 'no' }, { title: 'Unknown (not asked / no answer)', value: 'unknown' }], layout: 'radio', direction: 'horizontal' } }),
    defineField({ name: 'minLeaseMonths', title: 'Shortest lease accepted (months)', type: 'number',
      hidden: ({ document }) => document?.intent === 'sale',
      description: 'From the owner. Leave empty when unknown.', validation: R => R.min(1).max(12).integer() }),
    defineField({ name: 'viewingNoticeDays', title: 'Viewing notice (days ahead)', type: 'number',
      description: 'From the owner. Leave empty when unknown.', validation: R => R.min(0).max(30).integer() }),
    defineField({
      name: 'shortLeaseRates', title: 'Rent for shorter leases', type: 'array',
      hidden: ({ document }) => document?.intent === 'sale',
      description: 'One row per lease length the owner quoted, e.g. 6 months = 25,000/month.',
      of: [{
        type: 'object', name: 'leaseRate',
        fields: [
          defineField({ name: 'months', title: 'Lease length (months)', type: 'number', validation: R => R.required().min(1).max(12).integer() }),
          defineField({ name: 'rentTHB', title: 'Rent ฿/month', type: 'number', validation: R => R.required().min(0) }),
          defineField({ name: 'note', title: 'Note', type: 'string', description: 'Deposit or other terms the owner gave' }),
          defineField({ name: 'askedAt', title: 'Owner answered on', type: 'date' }),
        ],
        preview: { select: { m: 'months', r: 'rentTHB' }, prepare: ({ m, r }) => ({ title: `${m} months · ฿${(r ?? 0).toLocaleString()}/month` }) },
      }],
    }),
    // Owner's conditions about who may rent (Sakchai 28 Dec 2026). Fill these whenever the owner states one, in the post or in chat,
    // so the next seeker who asks is not sent back to the owner. Unknown / empty = not stated: the unit still counts as a match.
    defineField({ name: 'companyLeasePolicy', title: 'Owner accepts a company lease', type: 'string', initialValue: 'unknown',
      hidden: ({ document }) => document?.intent === 'sale',
      options: { list: [{ title: 'Yes', value: 'yes' }, { title: 'No (individuals only)', value: 'no' }, { title: 'Unknown (not stated)', value: 'unknown' }], layout: 'radio', direction: 'horizontal' } }),
    defineField({ name: 'maxOccupants', title: 'Most occupants the owner accepts', type: 'number',
      hidden: ({ document }) => document?.intent === 'sale',
      description: 'From the owner. Leave empty when unknown.', validation: R => R.min(1).max(20).integer() }),
    defineField({ name: 'visaPolicy', title: 'Visa / work permit the owner requires', type: 'string', initialValue: 'unknown',
      hidden: ({ document }) => document?.intent === 'sale',
      options: { list: [{ title: 'Work permit required', value: 'workPermit' }, { title: 'No requirement', value: 'none' }, { title: 'Unknown (not stated)', value: 'unknown' }], layout: 'radio', direction: 'horizontal' } }),
    defineField({ name: 'visaNote', title: 'Visa / work permit note', type: 'string',
      hidden: ({ document }) => document?.intent === 'sale',
      description: 'e.g. "no DTV visa" + where the owner said it' }),
    // Free text on purpose: what the owner said about tenants that is not one of the fields above, nationality included.
    // Never used to match or filter units and never repeated to seekers (Bot Rules: no nationality or religion restrictions).
    defineField({ name: 'ownerTenantNote', title: 'Other tenant conditions the owner stated', type: 'text', rows: 2,
      hidden: ({ document }) => document?.intent === 'sale',
      description: 'In the owner\'s own words, with the date and where they said it. Internal only: not used for matching, never passed on to seekers.' }),
    // The /condo search asks "When" (move-in month): a unit shows when this date is on or before the end of that month. Empty = available now.
    defineField({ name: 'availableFrom', title: 'Available from', type: 'date',
      description: 'The date the unit can be moved into (rent) or handed over (sale). Leave empty when it is available now.' }),
    defineField({
      name: 'status', title: 'Status', type: 'string', initialValue: 'candidate',
      options: { list: ['candidate', 'verified', 'published', 'taken', 'expired'] },
      description: 'candidate = รอทีมตรวจ · published = ขึ้นบอร์ด/เว็บได้',
    }),
    defineField({
      name: 'pinToBoard', title: 'Pin to Board · ปักขึ้นบอร์ดแน่นอน', type: 'boolean',
      description: 'ล็อกให้ห้องนี้ติดบอร์ดเสมอ (ยังต้อง status published + มี contact)',
    }),
    defineField({
      name: 'hideFromBoard', title: 'Hide from Board · ไม่เอาขึ้นบอร์ด', type: 'boolean',
      description: 'ตรวจแล้วแต่ไม่อยากโชว์บนจอ — ระบบคัดอัตโนมัติจะข้ามห้องนี้',
    }),
    /* สถานะดีล — คนละเรื่องกับ status ด้านบน · status คือสถานะของ "ข้อมูล"
       (รอตรวจ/ตรวจแล้ว/หายจากตลาด) ซึ่งมีสามที่กรองใช้อยู่ ถ้าเอาสถานะดีลไปปนจะ
       เปลี่ยนว่าห้องไหนถูกคัดขึ้นบอร์ด · ตัวนี้คือสถานะของ "การขาย" ที่ทีมกดเอง
       และเป็นตัวเดียวที่บอร์ดกับป๊อปอัปเอาไปแสดง */
    defineField({
      name: 'dealStage', title: 'Deal Stage · สถานะดีล', type: 'string',
      options: { list: [
        { title: 'ว่าง — ยังไม่มีความเคลื่อนไหว', value: '' },
        { title: '👀 อยู่ระหว่างนัดชม',            value: 'viewing' },
        { title: '💬 กำลังคุยกับผู้สนใจ',           value: 'talking' },
        { title: '✅ ปิดดีลแล้ว (เช่า/ขายไปแล้ว)',   value: 'closed' },
      ] },
      description: 'กดจากแผง "สถานะดีล" ในเครื่องมือ Unit Boards ได้เลย ไม่ต้องมาแก้ที่นี่',
    }),
    defineField({
      name: 'dealStageAt', title: 'Deal Stage Since · เปลี่ยนสถานะเมื่อ', type: 'date',
      description: 'ห้องที่ปิดดีลจะโชว์บนบอร์ด 30 วันนับจากวันนี้ แล้วหลุดออกเอง',
    }),
    defineField({ name: 'lastCheckedAt', title: 'Last Checked', type: 'date' }),
    defineField({
      name: 'firstSeenAt', title: 'First Seen · พบครั้งแรก', type: 'date',
      description: 'รอบแรกที่ pipeline พบห้องนี้ — ห้องที่เพิ่งพบในรอบล่าสุดติดป้าย NEW บนบอร์ด',
    }),
    /* ล็อกว่าห้องนี้เคยถูกคัดขึ้นบอร์ดฝั่งนี้ (เช่า/ขายแยกกันเพราะ intent = ฝั่งอยู่แล้ว) —
       stamp ตอน Save lineup ใน Unit Boards · pipeline สงวนค่าเดิมทุกรอบ ไม่ล้าง */
    defineField({ name: 'onBoardFirstAt', title: 'ขึ้นบอร์ดครั้งแรก', type: 'date', readOnly: true,
      description: 'วันแรกที่ห้องนี้ถูกคัดเข้า lineup — มีค่า = เคยขึ้นบอร์ดฝั่งนี้' }),
    defineField({ name: 'onBoardLastAt', title: 'ขึ้นบอร์ดล่าสุด', type: 'date', readOnly: true }),
    defineField({
      name: 'priceHistory', title: 'Price History · ประวัติราคา', type: 'array',
      description: 'time-series ต่อห้อง — pipeline เติมทุกรอบที่ราคาเปลี่ยน (ห้ามลบของเก่า)',
      of: [{
        type: 'object',
        name: 'pricePoint',
        fields: [
          defineField({ name: 'date', title: 'Date', type: 'date', validation: R => R.required() }),
          defineField({ name: 'price', title: 'Price ฿', type: 'number', validation: R => R.required() }),
          defineField({ name: 'nListings', title: 'N Listings', type: 'number' }),
        ],
        preview: {
          select: { date: 'date', price: 'price' },
          prepare: ({ date, price }) => ({ title: `${date} — ฿${(price ?? 0).toLocaleString()}` }),
        },
      }],
    }),
    // Facebook marketing — were written by the posting routine but missing from the schema, so
    // Studio hid them and reported unknown fields (11 Nov 2026).
    defineField({ name: 'features', title: 'Features', type: 'array', of: [{ type: 'string' }], options: { layout: 'tags' } }),
    defineField({
      name: 'fbInfographic', title: 'Facebook infographic', type: 'object',
      fields: [
        defineField({ name: 'pages', title: 'Pages (cover first)', type: 'array', of: [{ type: 'image' }], options: { layout: 'grid' } }),
        defineField({ name: 'heroPhoto', title: 'Hero photo', type: 'image' }),
        defineField({ name: 'gallery', title: 'Gallery', type: 'array', options: { layout: 'grid' },
          of: [{ type: 'image', fields: [defineField({ name: 'label', title: 'Label', type: 'string' })] }] }),
        // Room card headline — the two-line title on the IG story AND the kiosk room slide
        // (one format for both). Line 1 prints white, line 2 bronze. Empty = the card
        // builds one from the data ("1-bed condo" / "on the 24th floor").
        defineField({ name: 'headline1', title: 'Headline line 1 · หัวข้อบรรทัด 1', type: 'string',
          description: 'White line, short — e.g. "Cosy 1-bed". English, max ~24 characters (longer may not fit the card).',
          validation: (r) => r.max(24).warning('Long headline — may not fit on the card') }),
        defineField({ name: 'headline2', title: 'Headline line 2 · หัวข้อบรรทัด 2', type: 'string',
          description: 'Bronze line — e.g. "on the 24th floor". English, max ~26 characters (longer may not fit the card).',
          validation: (r) => r.max(26).warning('Long headline — may not fit on the card') }),
        defineField({ name: 'highlights', title: 'Highlights', type: 'array', of: [{ type: 'string' }],
          description: 'Real selling points of the unit only — never lease terms or availability.' }),
        defineField({ name: 'generatedAt', title: 'Generated at', type: 'datetime' }),
      ],
    }),
    defineField({
      name: 'fbPosts', title: 'Social media posts', type: 'array',
      description: 'Where WE posted this listing (output): Facebook groups, the aquamx page feed, Instagram, Marketplace. The poster checks this list before posting, so a listing is not posted twice in one channel. Posts by the owner or other agents go in Source posts, not here.',
      of: [{
        type: 'object',
        name: 'fbPost',
        fields: [
          defineField({ name: 'kind', title: 'Kind', type: 'string',
            options: { list: ['group post', 'reply to request', 'page post'] } }),
          defineField({ name: 'channel', title: 'Channel', type: 'reference', to: [{ type: 'demandSource' }] }),
          defineField({ name: 'group', title: 'Group name (legacy text)', type: 'string' }),
          defineField({ name: 'person', title: 'Person replied to (legacy)', type: 'string',
            description: 'Old reply entries only. New replies are logged on the lead (Bot & Team Log).' }),
          defineField({ name: 'url', title: 'Post link', type: 'url' }),
          defineField({ name: 'postedAt', title: 'Posted at', type: 'datetime' }),
          defineField({ name: 'status', title: 'Status', type: 'string',
            options: { list: ['live', 'pending approval', 'removed'] } }),
          defineField({ name: 'note', title: 'Note', type: 'string' }),
        ],
        preview: {
          select: { kind: 'kind', group: 'group', ch: 'channel.sourceName', code: 'channel.shortCode', at: 'postedAt', status: 'status' },
          prepare: ({ kind, group, ch, code, at, status }) => ({
            title: `${code ? code + ' · ' : ''}${ch || group || '—'}`,
            subtitle: [kind, (at || '').slice(0, 10), status].filter(Boolean).join(' · '),
          }),
        },
      }],
    }),
    // Source posts (input) - where the owner or another agent posted this unit. Kept apart from
    // fbPosts (our own posts). The poster skips every group listed here, so we never post a unit
    // into a group where its owner already has it (Sakchai, 18 Nov 2026).
    defineField({
      name: 'sourcePosts', title: 'Source posts', type: 'array',
      description: 'Where the owner or another agent posted this unit (input) - including the post we got the unit from. The poster never posts this unit into any group listed here.',
      of: [{
        type: 'object',
        name: 'sourcePost',
        fields: [
          defineField({ name: 'channel', title: 'Group', type: 'reference', to: [{ type: 'demandSource' }],
            description: 'Empty for Marketplace listings.' }),
          defineField({ name: 'url', title: 'Post link', type: 'url' }),
          defineField({ name: 'postedBy', title: 'Posted by', type: 'string', description: 'Name exactly as shown on the post.' }),
          defineField({ name: 'posterType', title: 'Owner or agent', type: 'string',
            options: { list: [{ title: 'Owner', value: 'owner' }, { title: 'Agent', value: 'agent' }], layout: 'radio' } }),
          defineField({ name: 'isOrigin', title: 'We got this unit from this post', type: 'boolean' }),
          defineField({ name: 'lead', title: 'Lead', type: 'reference', to: [{ type: 'lead' }] }),
          defineField({ name: 'seenAt', title: 'Seen at', type: 'datetime' }),
          defineField({ name: 'note', title: 'Note', type: 'string' }),
        ],
        preview: {
          select: { ch: 'channel.sourceName', code: 'channel.shortCode', by: 'postedBy', type: 'posterType', origin: 'isOrigin', url: 'url' },
          prepare: ({ ch, code, by, type, origin, url }) => ({
            title: `${code ? code + ' · ' : ''}${ch || ((url || '').includes('marketplace') ? 'Facebook Marketplace' : '—')}`,
            subtitle: [by, type, origin ? 'origin' : ''].filter(Boolean).join(' · '),
          }),
        },
      }],
    }),
    defineField({ name: 'internalNote', title: 'Internal Note', type: 'text' }),
  ],

  preview: {
    select: { refCode: 'refCode', projectName: 'projectName', intent: 'intent', bedType: 'bedType', sqm: 'sqm', price: 'priceTHB', status: 'status', tier: 'dealTier' },
    prepare: ({ refCode, projectName, intent, bedType, sqm, price, status, tier }) => ({
      title: `${refCode} · ${bedType} ${sqm}sqm · ${intent}`,
      subtitle: `${projectName} · ฿${(price ?? 0).toLocaleString()} · ${status}${tier ? ' · ' + tier.toUpperCase() : ''}`,
    }),
  },
})
