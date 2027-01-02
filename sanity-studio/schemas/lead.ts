import { defineField, defineType } from 'sanity'

/** One standard station list for lead.stationsWanted, so demand can be matched to projects. */
const SEEKER_STATIONS = [
  // BTS Sukhumvit line
  'BTS Mo Chit', 'BTS Saphan Khwai', 'BTS Ari', 'BTS Sanam Pao', 'BTS Victory Monument', 'BTS Phaya Thai',
  'BTS Ratchathewi', 'BTS Siam', 'BTS Chit Lom', 'BTS Phloen Chit', 'BTS Nana', 'BTS Asok', 'BTS Phrom Phong',
  'BTS Thong Lo', 'BTS Ekkamai', 'BTS Phra Khanong', 'BTS On Nut', 'BTS Bang Chak', 'BTS Punnawithi',
  'BTS Udom Suk', 'BTS Bang Na', 'BTS Bearing',
  // BTS Silom line
  'BTS National Stadium', 'BTS Ratchadamri', 'BTS Sala Daeng', 'BTS Chong Nonsi', 'BTS Saint Louis',
  'BTS Surasak', 'BTS Saphan Taksin', 'BTS Krung Thon Buri', 'BTS Wongwian Yai', 'BTS Pho Nimit',
  // MRT Blue line
  'MRT Sanam Chai', 'MRT Itsaraphap', 'MRT Hua Lamphong', 'MRT Sam Yan', 'MRT Si Lom', 'MRT Lumphini',
  'MRT Khlong Toei', 'MRT Queen Sirikit National Convention Centre', 'MRT Sukhumvit', 'MRT Phetchaburi',
  'MRT Phra Ram 9', 'MRT Thailand Cultural Centre', 'MRT Huai Khwang', 'MRT Sutthisan', 'MRT Ratchadaphisek',
  'MRT Lat Phrao', 'MRT Phahon Yothin', 'MRT Chatuchak Park', 'MRT Bang Sue',
  // Airport Rail Link
  'ARL Ratchaprarop', 'ARL Makkasan', 'ARL Ramkhamhaeng', 'ARL Hua Mak',
]


/**
 * Required fields for leads (Sakchai 20 Dec 2026: "แก้เลย").
 * They apply only to leads created from 21 Dec 2026, Bangkok time, so older leads
 * and the bots that update them are not blocked. Studio refuses to publish a lead
 * that breaks them; tasks that write through the API must run the same check
 * (Bot Rules › "Lead required fields") before they publish.
 */
const RULES_FROM = '2026-12-20T17:00:00Z' // 21 Dec 2026 00:00 Bangkok
const isNewLead = (d: any) => !d?._createdAt || d._createdAt >= RULES_FROM
const isFb      = (d: any) => d?.source === 'facebook'
const isSeeker  = (d: any) => (d?.leadType ?? 'findCondo') === 'findCondo'
const isLister  = (d: any) => d?.leadType === 'listProperty'
const fbSeeker  = (d: any) => isFb(d) && isSeeker(d)
const fbLister  = (d: any) => isFb(d) && isLister(d)
const isEmpty   = (v: any) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
const saidNotStated = (d: any, key: string) => (d?.notStated ?? []).includes(key)
/** Required when `when(doc)` is true, unless the "Not stated in the post" box for `key` is ticked. */
const need = (when: (d: any) => boolean, key?: string, msg = 'Required for this lead') =>
  (Rule: any) => Rule.custom((v: any, ctx: any) => {
    const d = ctx.document
    if (!isNewLead(d) || !when(d)) return true
    if (key && saidNotStated(d, key)) return true
    return isEmpty(v) ? msg : true
  })

/**
 * Lead — someone who came to US (kiosk, web, LINE OA) wanting one thing.
 *
 * One schema for every kind of request, told apart by `leadType`:
 *   Find a condo · List a property · Shop & services · Order
 * A party (WHO this is — one per person, keyed by LINE user id) can hold any
 * number of leads over time, but at most one OPEN lead per type. The party is
 * linked from the moment the lead is created.
 *
 * Not a lead: the team calling an agent or owner from the Unit Board — that
 * lives in unitSource.contactLog / bestContact / cobrokeStatus (internal).
 *
 * Status: new → contacted → qualified → won / lost (won/lost = closed).
 */
export default defineType({
  name:  'lead',
  title: 'Lead',
  type:  'document',

  groups: [
    { name: 'overview', title: 'Overview', default: true },
    { name: 'request',  title: 'Request'                 },
    { name: 'contact',  title: 'Contact Info'            },
    { name: 'viewing',  title: 'Viewing · นัดชม'          },
    { name: 'notes',    title: 'Notes'                   },
  ],

  fields: [

    // ── Overview ──────────────────────────────────────────────────────────────

    defineField({
      group:       'overview',
      name:        'status',
      title:       'Status',
      type:        'string',
      options: {
        list: [
          { title: '🆕 New',          value: 'new'       },
          { title: '📞 Contacted',    value: 'contacted' },
          { title: '✅ Qualified',    value: 'qualified' },
          { title: '🏆 Won',          value: 'won'       },
          { title: '❌ Lost',         value: 'lost'      },
        ],
        layout: 'radio',
      },
      initialValue: 'new',
      description: 'Contacted = we sent them something (it must be in the Bot & Team Log). Qualified = passes our check AND matched to a unit we offered. Won = deal closed. Lost = closed without a deal (pick the reason).',
      validation:   Rule => Rule.required().custom((v: any, ctx: any) => {
        const d: any = ctx.document
        if (!isNewLead(d) || !(isSeeker(d) || isLister(d))) return true
        const sent = (d?.aiReplies ?? []).some((r: any) => r?.kind === 'reply' && !isEmpty(r?.finalText))
        if (['contacted', 'qualified', 'won'].includes(v) && !sent)
          return 'Contacted / Qualified / Won need the message we sent in Bot & Team Log (kind: Team reply)'
        if (v === 'qualified' && isSeeker(d) && !(d?.qualification === 'qualified' && d?.matchResult === 'matched' && !isEmpty(d?.unitsOffered)))
          return 'Qualified = Qualification "Qualified" + Match "Matched" + at least one unit offered'
        return true
      }),
    }),

    defineField({
      group:  'overview',
      name:   'leadType',
      title:  'Lead Type',
      type:   'string',
      description: 'What this person came for. Set by the LINE bot / kiosk; existing leads were back-filled (with application documents → Shop & services, otherwise Find a condo).',
      options: {
        list: [
          { title: '🔎 Find a condo',     value: 'findCondo'    },
          { title: '🏠 List a property',  value: 'listProperty' },
          { title: '🏪 Shop & services',  value: 'shop'         },
          { title: '📦 Order',            value: 'order'        },
          { title: '🏢 Leasing (juristic person · install screens)', value: 'leasing' },
        ],
        layout: 'radio',
      },
      initialValue: 'findCondo',
      validation:   Rule => Rule.required(),
    }),

    defineField({
      group:  'overview',
      name:   'interestType',
      title:  'Rent or Sale',
      type:   'string',
      description: 'Find a condo: wants to rent or to buy. List a property: offering it for rent, for sale, or both — kept here per request (party › Property Owner Info no longer holds it).',
      options: {
        list: [
          { title: 'Rent', value: 'rent' },
          { title: 'Sale', value: 'sale' },
          { title: 'Both', value: 'both' },
        ],
        layout: 'radio',
      },
      hidden: ({ document }: any) => !['findCondo', 'listProperty'].includes(document?.leadType ?? 'findCondo'),
      validation: need((d) => isFb(d) && (isSeeker(d) || isLister(d))),
    }),

    defineField({
      group:  'overview',
      name:   'source',
      title:  'Lead Source',
      type:   'string',
      options: {
        list: [
          { title: '🖥️ Kiosk',      value: 'kiosk'    },
          { title: '🌐 Web',         value: 'web'      },
          { title: '💬 LINE chat',   value: 'line'     },
          { title: '🤝 Referral',    value: 'referral' },
          { title: '👋 Direct',      value: 'direct'   },
          { title: '🧑‍💼 Team-booked', value: 'team'    },
          { title: '📘 Facebook group', value: 'facebook' },
          { title: 'Other',          value: 'other'    },
        ],
      },
      initialValue: 'kiosk',
    }),


    // ── How we got this lead, and whether it is worth working (Sakchai 20 Dec 2026) ──

    defineField({
      group:       'overview',
      name:        'foundVia',
      title:       'Found via',
      type:        'string',
      description: 'How WE found this lead — so a group is judged on what our scans find, not on links Sakchai sent.',
      options: { list: [
        { title: 'Group scan',                         value: 'groupScan' },
        { title: 'Link sent by Sakchai',               value: 'sakchaiLink' },
        { title: 'Facebook search',                    value: 'fbSearch' },
        { title: 'Came to us (LINE / page / kiosk / web)', value: 'inbound' },
        { title: 'Other',                              value: 'other' },
      ], layout: 'radio' },
      validation: need(isFb),
    }),

    defineField({
      group:       'overview',
      name:        'sourceGroup',
      title:       'Source group',
      type:        'reference',
      to:          [{ type: 'demandSource' }],
      description: 'The Facebook group (Marketing Channel) the post is in — used to count leads per group.',
      hidden:      ({ document }: any) => !document?.sourceGroup && !isFb(document),
      validation:  need((d) => isFb(d) && String(d?.sourceUrl ?? '').includes('/groups/')),
    }),

    defineField({
      group:       'overview',
      name:        'notStated',
      title:       'Not stated in the post',
      type:        'array',
      of:          [{ type: 'string' }],
      description: 'Tick what the post really does not say, so a required field may stay empty. Never tick to skip reading the post.',
      options: { list: [
        { title: 'Budget',                    value: 'budget' },
        { title: 'Lease term',                value: 'lease' },
        { title: 'Bedrooms',                  value: 'bedrooms' },
        { title: 'Area / station / building', value: 'area' },
        { title: 'Post date',                 value: 'postedAt' },
      ], layout: 'grid' },
      hidden: ({ document }: any) => !isFb(document),
    }),

    defineField({
      group:       'overview',
      name:        'qualification',
      title:       'Qualification',
      type:        'string',
      description: 'Find a condo. Qualified = rent 15,000+ THB a month (or a purchase), a real seeker in Bangkok, enough to match (at least area and bedrooms). Lease length does NOT decide it — that is checked in Match.',
      options: { list: [
        { title: 'Qualified',     value: 'qualified' },
        { title: 'Not qualified', value: 'notQualified' },
      ], layout: 'radio' },
      hidden:     ({ document }: any) => !isSeeker(document),
      validation: need(fbSeeker),
    }),

    defineField({
      group:   'overview',
      name:    'notQualifiedReason',
      title:   'Not qualified because',
      type:    'string',
      options: { list: [
        { title: 'Rent under 15,000 THB',        value: 'underBudget' },
        { title: 'Not a seeker (listing / ad)',  value: 'notSeeker' },
        { title: 'Outside Bangkok',              value: 'outsideBangkok' },
        { title: 'Daily / weekly stay',          value: 'dailyWeekly' },
        { title: 'Too little to match on',      value: 'tooLittleInfo' },
      ] },
      hidden:     ({ document }: any) => document?.qualification !== 'notQualified',
      validation: need((d) => fbSeeker(d) && d?.qualification === 'notQualified'),
    }),

    defineField({
      group:       'overview',
      name:        'matchResult',
      title:       'Match with our stock',
      type:        'string',
      description: 'Qualified leads only. Matched = at least one unit fits area, size, budget AND lease length (units whose owner accepts a short lease count — see the unit\'s short-lease answer).',
      options: { list: [
        { title: 'Matched',  value: 'matched' },
        { title: 'No match', value: 'noMatch' },
      ], layout: 'radio' },
      hidden:     ({ document }: any) => document?.qualification !== 'qualified',
      validation: need((d) => fbSeeker(d) && d?.qualification === 'qualified'),
    }),

    defineField({
      group:       'overview',
      name:        'noMatchReason',
      title:       'No match because',
      type:        'string',
      description: 'Tells us what stock to look for next.',
      options: { list: [
        { title: 'No unit in that area',                       value: 'noUnitInArea' },
        { title: 'Our units there are too small',              value: 'tooSmall' },
        { title: 'Our units there cost more than the budget',  value: 'overBudget' },
        { title: 'Owners do not accept this lease length',     value: 'leaseTooShort' },
        { title: 'Pets not allowed in our units',              value: 'pets' },
        { title: 'Agent poster — we only have agent units there', value: 'agentUnitsOnly' },
      ] },
      hidden:     ({ document }: any) => document?.matchResult !== 'noMatch',
      validation: need((d) => fbSeeker(d) && d?.matchResult === 'noMatch'),
    }),

    defineField({
      group:       'overview',
      name:        'unitsOffered',
      title:       'Units offered',
      type:        'array',
      of:          [{ type: 'reference', to: [{ type: 'unitProfile' }] }],
      description: 'Every unit we sent this person.',
      hidden:      ({ document }: any) => !isSeeker(document),
      validation:  need((d) => fbSeeker(d) && d?.matchResult === 'matched' && ['contacted', 'qualified', 'won'].includes(d?.status)),
    }),

    defineField({
      group:   'overview',
      name:    'lostReason',
      title:   'Lost because',
      type:    'string',
      options: { list: [
        { title: 'Not qualified',            value: 'notQualified' },
        { title: 'No match in our stock',    value: 'noMatch' },
        { title: 'No reply',                 value: 'noReply' },
        { title: 'Took a unit elsewhere',    value: 'foundElsewhere' },
        { title: 'Changed plans',            value: 'changedPlans' },
        { title: 'Other (see notes)',        value: 'other' },
      ] },
      hidden:     ({ document }: any) => document?.status !== 'lost',
      validation: need((d) => (isSeeker(d) || isLister(d)) && d?.status === 'lost'),
    }),

    defineField({
      group:       'overview',
      name:        'wonUnit',
      title:       'Deal: unit',
      type:        'reference',
      to:          [{ type: 'unitProfile' }],
      hidden:      ({ document }: any) => document?.status !== 'won',
      validation:  need((d) => isSeeker(d) && d?.status === 'won'),
    }),

    defineField({
      group:       'overview',
      name:        'wonCommissionTHB',
      title:       'Deal: commission (THB)',
      type:        'number',
      hidden:      ({ document }: any) => document?.status !== 'won',
      validation:  need((d) => (isSeeker(d) || isLister(d)) && d?.status === 'won'),
    }),

    defineField({
      group:       'overview',
      name:        'sourceUrl',
      title:       'Source Post',
      type:        'url',
      description: 'The post this lead came from (e.g. a "looking for a condo" post in a Facebook group) — to go back to the thread and see whether they answered.',
      hidden:      ({ document }: any) => !document?.sourceUrl && document?.source !== 'facebook',
      validation:  need(isFb),
    }),

    defineField({
      group:       'overview',
      name:        'fbUserId',
      title:       'Facebook User ID (poster)',
      type:        'string',
      description: 'Numeric Facebook id of the person who wrote the post (from the author link …/groups/<group>/user/<id>/). The key for recognising the same person across groups — names are not reliable. Empty for anonymous posts.',
      hidden:      ({ document }: any) => !document?.fbUserId && document?.source !== 'facebook',
    }),

    defineField({
      group:       'overview',
      name:        'fbProfileUrl',
      title:       'Facebook Profile (poster)',
      type:        'url',
      description: 'Profile link of the person who wrote the post.',
      hidden:      ({ document }: any) => !document?.fbProfileUrl && document?.source !== 'facebook',
    }),

    defineField({
      group:       'overview',
      name:        'party',
      title:       'Linked Party',
      type:        'reference',
      to:          [{ type: 'party' }],
      description: 'Who this is. Linked when the lead is created — the bot finds or creates the party by LINE user id first (the LINE user id lives on the party, not here: Contact › LINE ID is what the person typed and cannot be messaged).',
    }),

    defineField({
      group:  'overview',
      name:   'assignedTo',
      title:  'Assigned To',
      type:   'string',
      description: 'Sales person responsible for this lead.',
    }),

    defineField({
      group:  'overview',
      name:   'followUpDate',
      title:  'Next Follow-up Date',
      type:   'date',
    }),

    defineField({
      group:    'overview',
      name:     'firstMessage',
      title:    'First Message',
      type:     'text',
      rows:     2,
      readOnly: true,
      description: 'Exactly what the person typed when this lead opened — never a summary.',
    }),

    defineField({
      group:    'overview',
      name:     'aiReplies',
      title:    'Bot & Team Log',
      type:     'array',
      readOnly: true,
      validation: (Rule: any) => Rule.custom((v: any, ctx: any) => {
        if (!isNewLead(ctx.document)) return true
        const bad = (v ?? []).filter((r: any) => r?.kind === 'reply' && (isEmpty(r?.channel) || isEmpty(r?.finalText) || isEmpty(r?.at)))
        return bad.length ? `${bad.length} team repl${bad.length > 1 ? 'ies' : 'y'} missing channel, text or time` : true
      }),
      description: 'Every reply the AI drafted and what the team did with it, every "talk to a person" handoff, and the team\'s notes of what they talked about with this customer (📝 in the LINE group). Read to decide when a topic is safe to auto-send.',
      of: [{
        type: 'object',
        name: 'aiReply',
        fields: [
          defineField({ name: 'kind',     title: 'Kind',   type: 'string', options: { list: [
            { title: 'AI draft',  value: 'draft'   },
            { title: 'Handoff',   value: 'handoff' },
            { title: 'Team note', value: 'note'    },
            { title: 'Team reply (outside the bot)', value: 'reply' },
            { title: 'Customer answer — no reply needed', value: 'noted' },
          ] } }),
          // Reply log — how we answered this person outside the LINE bot (Facebook comment, DM…).
          // One entry per message sent; filled for every reply so nothing lives only in a work log.
          defineField({ name: 'channel', title: 'Channel', type: 'string', options: { list: [
            { title: 'Facebook comment', value: 'fbComment' },
            { title: 'Facebook DM',      value: 'fbDm'      },
            { title: 'LINE',             value: 'line'      },
            { title: 'WhatsApp',         value: 'whatsapp'  },
            { title: 'Phone',            value: 'phone'     },
            { title: 'Email',            value: 'email'     },
          ] } }),
          defineField({ name: 'sentAs', title: 'Sent as', type: 'string', options: { list: [
            { title: 'aquamx page',      value: 'page'     },
            { title: 'Personal profile', value: 'personal' },
            { title: 'LINE OA',          value: 'lineOa'   },
            { title: 'LINE Live',        value: 'lineLive' },
          ] } }),
          defineField({ name: 'replyUrl', title: 'Link to our reply', type: 'url',
            description: 'Permalink of our comment, when there is one. DMs have none.' }),
          defineField({ name: 'imageSent', title: 'Image sent', type: 'string',
            description: 'Which image went with the message, e.g. "cover L24-U391 rent".' }),
          defineField({ name: 'screenshot', title: 'Screenshot of the sent message', type: 'image',
            description: 'Capture of the chat or comment right after sending - proof that it went out. Internal only: it shows the other person\'s name and photo.' }),
          defineField({ name: 'room', title: 'Room', type: 'string',
            description: 'Team note or reply: the room code(s) it is about (empty = about the customer in general).',
            hidden: ({ parent }: any) => parent?.kind !== 'note' && parent?.kind !== 'reply' }),
          defineField({ name: 'at',       title: 'At',       type: 'datetime' }),
          defineField({ name: 'topic',    title: 'Topic',    type: 'string' }),
          defineField({ name: 'question', title: 'Customer message', type: 'text', rows: 2 }),
          defineField({ name: 'draft',    title: 'AI draft', type: 'text', rows: 3 }),
          defineField({ name: 'action',   title: 'Team action', type: 'string', options: { list: [
            { title: 'Sent as drafted', value: 'sent'   },
            { title: 'Edited, then sent', value: 'edited' },
            { title: 'Held',            value: 'held'   },
            { title: 'Auto-sent',       value: 'auto'   },
            { title: 'Handed to team',  value: 'handoff' },
            { title: 'Noted, nothing to answer', value: 'noted' },
          ] } }),
          defineField({ name: 'finalText', title: 'Text sent / Note', type: 'text', rows: 3 }),
          defineField({ name: 'by',        title: 'By',        type: 'string' }),
          defineField({ name: 'endedAt',   title: 'Handoff ended', type: 'datetime' }),
        ],
        preview: {
          select: { kind: 'kind', at: 'at', action: 'action', topic: 'topic', by: 'by', text: 'finalText', room: 'room', channel: 'channel' },
          prepare: ({ kind, at, action, topic, by, text, room, channel }: any) => ({
            title: kind === 'reply'
              ? `↩️ ${channel ?? 'reply'}${room ? ` · ${room}` : ''} · ${String(text ?? '').slice(0, 60)}`
              : kind === 'note'
              ? `📝 ${room ? `${room} · ` : ''}${String(text ?? '').slice(0, 80)}`
              : `${kind === 'handoff' ? '🙋 Handoff' : '💬 AI draft'}${topic ? ` · ${topic}` : ''}${action ? ` → ${action}` : ''}`,
            subtitle: [at ? String(at).slice(0, 16).replace('T', ' ') : '', by].filter(Boolean).join(' · '),
          }),
        },
      }],
    }),

    // ── Request — the fields that belong to this lead type only ───────
    // (budget, unit of interest and preferred time already live under
    //  Contact Info and are reused, not repeated here)

    defineField({ group: 'request', name: 'bedrooms', title: 'Bedrooms', type: 'string',
      options: { list: ['Studio', '1', '2', '3', '4+'] },
      validation: need(fbSeeker, 'bedrooms'),
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'areaWanted', title: 'Area / Station', type: 'string',
      description: 'As the person said it, e.g. "ทองหล่อ", "near Asok". Required (for Facebook seekers) unless Stations wanted or Buildings Wanted is filled.',
      validation: (Rule: any) => Rule.custom((v: any, ctx: any) => {
        const d: any = ctx.document
        if (!isNewLead(d) || !fbSeeker(d) || saidNotStated(d, 'area')) return true
        return isEmpty(v) && isEmpty(d?.stationsWanted) && isEmpty(d?.buildingsWanted) ? 'Fill Area, Stations or Buildings — or tick "Not stated in the post"' : true
      }),
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'moveIn', title: 'Move-in', type: 'string',
      description: 'As the person said it, e.g. "ต้นเดือนหน้า".',
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'leaseTermMonths', title: 'Lease term (months)', type: 'string',
      description: 'Number of months, or a range as stated, e.g. "3", "6-12", "12+".',
      validation: need((d) => fbSeeker(d) && d?.interestType !== 'sale', 'lease'),
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'specialNeeds', title: 'Special needs', type: 'array', of: [{ type: 'string' }],
      options: { layout: 'tags' },
      description: 'Anything that rules a unit in or out: pets, wheelchair access, small children, required floor, must-have facilities.',
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),

    // ── Find a condo: fields for matching demand to projects (Sakchai 9 Dec 2026) ──
    // Turned into a list of projects to search Facebook for stock. Filled by every
    // seeker scan; see Bot Rules › Facebook Outreach › wording "Fill the seeker fields".
    defineField({ group: 'request', name: 'stationsWanted', title: 'Stations wanted', type: 'array', of: [{ type: 'string' }],
      options: { list: SEEKER_STATIONS },
      description: 'Each station the person named, or the station of a soi or area they named (Thonglor → Thong Lo). Picked from one standard list so it can be matched to projects. The words they used stay in Area / Station.',
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'budgetMin', title: 'Budget from (THB)', type: 'number',
      description: 'Lower end of a stated range. A single figure goes in Budget to (and in Budget).',
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'budgetMax', title: 'Budget to (THB)', type: 'number',
      description: 'Upper end of the range, or the single figure stated. Per month for rent, total for a purchase.',
      validation: need(fbSeeker, 'budget'),
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'projectsNotListed', title: 'Projects named, not in our list', type: 'array', of: [{ type: 'string' }],
      options: { layout: 'tags' },
      description: 'Project names the person mentioned that have no Project Site yet — counted to decide which projects to add.',
      hidden: ({ document }: any) => !['findCondo', 'listProperty'].includes(document?.leadType ?? 'findCondo') }),
    defineField({ group: 'request', name: 'posterRole', title: 'Posted by', type: 'string',
      options: { list: [
        { title: 'The person looking (direct)', value: 'direct' },
        { title: 'An agent for a client',      value: 'agent' },
        { title: 'Not clear from the post',    value: 'unknown' },
      ], layout: 'radio' },
      description: 'Find a condo: the seeker or an agent. List a property: direct = the OWNER; agent = anyone else.',
      validation: need((d) => fbSeeker(d) || fbLister(d)),
      hidden: ({ document }: any) => !['findCondo', 'listProperty'].includes(document?.leadType ?? 'findCondo') }),
    defineField({ group: 'request', name: 'postLanguage', title: 'Post language', type: 'string',
      options: { list: [
        { title: 'Thai',    value: 'th' },
        { title: 'English', value: 'en' },
        { title: 'Chinese', value: 'zh' },
        { title: 'Other',   value: 'other' },
      ], layout: 'radio' },
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo' }),
    defineField({ group: 'request', name: 'postedAt', title: 'Posted at', type: 'datetime',
      description: 'When the person posted (from the post), not when we found it.',
      validation: need(isFb, 'postedAt'),
      hidden: ({ document }: any) => !document?.sourceUrl && document?.source !== 'facebook' }),

    defineField({ group: 'request', name: 'listingProject', title: 'Project', type: 'reference', to: [{ type: 'projectSite' }],
      description: 'List a property: the building the unit is in. Leasing: the Project Site the juristic person filled in from the LINE form. A building not in our list goes in "Projects named, not in our list" instead.',
      validation: (Rule: any) => Rule.custom((v: any, ctx: any) => {
        const d: any = ctx.document
        if (!isNewLead(d) || !fbLister(d)) return true
        return isEmpty(v) && isEmpty(d?.projectsNotListed) ? 'Pick the Project, or write the building in "Projects named, not in our list"' : true
      }),
      hidden: ({ document }: any) => !['listProperty', 'leasing'].includes(document?.leadType) }),
    defineField({ group: 'request', name: 'leasingNo', title: 'Leasing No. · เลขที่เรื่อง', type: 'string', readOnly: true,
      description: 'LS-yymm-nnn — issued by the bot when the juristic person taps "สนใจ"; printed on every card about this request.',
      hidden: ({ document }: any) => document?.leadType !== 'leasing' }),
    defineField({ group: 'request', name: 'unitType', title: 'Unit Type', type: 'string',
      description: 'e.g. "2 bedrooms", "Studio 28 sqm".',
      hidden: ({ document }: any) => document?.leadType !== 'listProperty' }),
    defineField({ group: 'request', name: 'askingRent', title: 'Asking Rent (THB / month)', type: 'number',
      validation: need((d) => fbLister(d) && d?.interestType !== 'sale'),
      hidden: ({ document }: any) => document?.leadType !== 'listProperty' || document?.interestType === 'sale' }),
    defineField({ group: 'request', name: 'askingPrice', title: 'Asking Price (THB)', type: 'number',
      validation: need((d) => fbLister(d) && d?.interestType !== 'rent'),
      hidden: ({ document }: any) => document?.leadType !== 'listProperty' || document?.interestType === 'rent' }),
    defineField({ group: 'request', name: 'listingPlan', title: 'Plan Offered', type: 'string',
      description: 'What we offer this lister (owner or agent). Full Service: we act as agent, commission on close. Owner Direct: listing only, they pay the listing fee and take the leads. The outreach link (#unit code) signs them up on this plan.',
      options: { list: [
        { title: 'Full Service · ฝากทีมขาย', value: 'fullService' },
        { title: 'Owner Direct · listing only', value: 'ownerDirect' },
      ], layout: 'radio' },
      hidden: ({ document }: any) => document?.leadType !== 'listProperty' }),

    defineField({ group: 'request', name: 'businessType', title: 'Business Type', type: 'string',
      description: 'e.g. "laundry", "cleaning".',
      hidden: ({ document }: any) => document?.leadType !== 'shop' }),
    defineField({ group: 'request', name: 'buildingsWanted', title: 'Buildings Wanted', type: 'array',
      of: [{ type: 'reference', to: [{ type: 'projectSite' }] }],
      description: 'Shop: buildings it wants screens in. Find a condo: every project in our list the person named.',
      hidden: ({ document }: any) => !['shop', 'findCondo'].includes(document?.leadType ?? 'findCondo') }),
    defineField({ group: 'request', name: 'packageInterest', title: 'Package of Interest', type: 'string',
      hidden: ({ document }: any) => document?.leadType !== 'shop' }),

    defineField({ group: 'request', name: 'orderShop', title: 'Shop', type: 'reference', to: [{ type: 'provider' }],
      hidden: ({ document }: any) => document?.leadType !== 'order' }),
    defineField({ group: 'request', name: 'orderItems', title: 'Items', type: 'string',
      description: 'As the person said it, e.g. "น้ำแข็ง 2 ถุง".',
      hidden: ({ document }: any) => document?.leadType !== 'order' }),
    defineField({ group: 'request', name: 'deliverTo', title: 'Deliver To', type: 'string',
      description: 'Building and unit, e.g. "Park 24 · 1204".',
      hidden: ({ document }: any) => document?.leadType !== 'order' }),
    defineField({ group: 'request', name: 'orderNumber', title: 'Order No.', type: 'string', readOnly: true,
      description: 'AQ-… set by the bot when the order is placed — that also closes this lead. The order itself lives in the order system, not here.',
      hidden: ({ document }: any) => document?.leadType !== 'order' }),

    defineField({
      group:    'overview',
      name:     'firestoreLeadId',
      title:    'Firestore Lead ID',
      type:     'string',
      readOnly: true,
      description: 'Auto-set when synced from Firestore. Do not edit.',
    }),

    // ── Contact Info ──────────────────────────────────────────────────────────

    defineField({
      group:       'contact',
      name:        'contactName',
      title:       'Contact Name',
      type:        'string',
      description: 'Name as submitted in the inquiry form.',
    }),

    defineField({
      group:  'contact',
      name:   'contactPhone',
      title:  'Phone',
      type:   'string',
    }),

    defineField({
      group:  'contact',
      name:   'contactEmail',
      title:  'Email',
      type:   'string',
    }),

    defineField({
      group:  'contact',
      name:   'contactLineId',
      title:  'LINE ID',
      type:   'string',
    }),

    // ── เอกสารประกอบการสมัคร — ส่งจากมือถือหลัง lead เข้า ───────────────────
    // ไฟล์ถูกเตรียมจากฝั่งมือถือแล้ว (บัตร ปชช. ปิดศาสนา/กรุ๊ปเลือด + ประทับข้อความ
    // กำกับลงในภาพ) เจ้าหน้าที่ตรวจตรงนี้แล้วส่งค่าย · ลบทิ้งหลังติดตั้งเสร็จ (PDPA)
    defineField({
      group:  'contact',
      name:   'documents',
      title:  '📎 เอกสารประกอบการสมัคร',
      type:   'array',
      of: [{
        type: 'object',
        name: 'leadDocument',
        fields: [
          defineField({
            name: 'kind', title: 'ประเภท', type: 'string',
            options: { list: [
              { title: 'บัตรประชาชน / พาสปอร์ต', value: 'id_card' },
              { title: 'หนังสือรับรองบริษัท',     value: 'company_affidavit' },
              { title: 'บัตร ปชช. กรรมการ',       value: 'director_id' },
              { title: 'ภ.พ.20',                  value: 'vat_cert' },
            ]},
          }),
          defineField({ name: 'image', title: 'รูป', type: 'image' }),
          defineField({ name: 'file',  title: 'ไฟล์', type: 'file' }),
          defineField({ name: 'uploadedAt', title: 'ส่งเมื่อ', type: 'datetime', readOnly: true }),
        ],
        preview: {
          select: { kind: 'kind', at: 'uploadedAt', media: 'image' },
          prepare({ kind, at, media }) {
            const K: Record<string, string> = { id_card: 'บัตรประชาชน', company_affidavit: 'หนังสือรับรอง', director_id: 'บัตรกรรมการ', vat_cert: 'ภ.พ.20' }
            return { title: K[kind] ?? kind ?? '(ไม่ระบุ)', subtitle: at ? String(at).slice(0, 16).replace('T', ' ') : '', media }
          },
        },
      }],
    }),

    defineField({
      group:       'contact',
      name:        'unitInterest',
      title:       'Unit / Property of Interest',
      type:        'string',
      description: 'Unit ID or description from the inquiry.',
    }),

    defineField({
      group:  'contact',
      name:   'preferredTime',
      title:  'Preferred Contact / Viewing Time',
      type:   'string',
    }),

    defineField({
      group:  'contact',
      name:   'budget',
      title:  'Budget (THB)',
      type:   'number',
    }),

    // ── Viewing · นัดชม (spec §12.5 — slot object on lead, no new doc type) ──

    // One person = one Find-a-condo lead, however many rooms they ask to see
    // (decided 5 Oct 2026). Each room is one row here; the old one-room fields
    // below stay only for leads that were never moved over and hide when empty.
    defineField({
      group:       'viewing',
      name:        'viewings',
      title:       'Rooms & Viewings · ห้องที่ขอดู',
      type:        'array',
      description: 'One row per room this person asked to see. Written by the LINE bot / kiosk; the lead status follows the rows (any Won → Won · all Lost or Cancelled → Lost).',
      hidden: ({ document }: any) => (document?.leadType ?? 'findCondo') !== 'findCondo',
      of: [{
        type: 'object',
        name: 'leadViewing',
        fields: [
          defineField({ name: 'unitRef',   title: 'Unit Code', type: 'string', description: 'e.g. NBL-U185' }),
          defineField({ name: 'unitLabel', title: 'Room',      type: 'string', description: 'As shown to the customer, e.g. "2 ห้องนอน · 66 ตรม. · ชั้น 25".' }),
          defineField({ name: 'project',   title: 'Project',   type: 'string' }),
          defineField({ name: 'status',    title: 'Status',    type: 'string', options: { list: [
            { title: '🆕 Requested',          value: 'new'       },
            { title: '📞 Contacted',          value: 'contacted' },
            { title: '✅ Confirmed / Viewed', value: 'qualified' },
            { title: '🏆 Won',                value: 'won'       },
            { title: '❌ Not taken',          value: 'lost'      },
            { title: '🚫 Cancelled',          value: 'cancelled' },
          ] }, initialValue: 'new' }),
          defineField({ name: 'source',    title: 'Came From', type: 'string', options: { list: [
            { title: '🖥️ Kiosk', value: 'kiosk' }, { title: '🌐 Web', value: 'web' },
            { title: '💬 LINE chat', value: 'line' },
            { title: '🧑‍💼 Team-booked', value: 'team' }, { title: 'Other', value: 'other' },
          ], }, description: 'Team-booked = added by the team in aquamx-condofinder (customer agreed by phone / WhatsApp / in person).' }),
          defineField({ name: 'addedAt',   title: 'Asked At',  type: 'datetime', readOnly: true }),
          defineField({ name: 'bookingRef', title: 'Booking No. · เลขใบนัด', type: 'string', readOnly: true }),
          defineField({ name: 'submissionId', title: 'Submission ID', type: 'string', readOnly: true, hidden: true }),
          defineField({ name: 'firestoreLeadIds', title: 'Firestore Viewing IDs', type: 'array', of: [{ type: 'string' }], readOnly: true,
            description: 'The bot\'s own viewing record(s) for this room — more than one when the same room was sent twice.' }),
          defineField({ name: 'appointment', title: 'Appointment · นัดชม', type: 'object', fields: [
            defineField({ name: 'requestedDate', title: 'Requested Date', type: 'date' }),
            defineField({ name: 'requestedTime', title: 'Requested Time', type: 'string' }),
            defineField({ name: 'proposedSlots', title: 'Proposed Alternatives', type: 'array', of: [{ type: 'string' }] }),
            defineField({ name: 'confirmedAt',       title: 'Confirmed At', type: 'datetime' }),
            defineField({ name: 'contactRevealedAt', title: 'Contact Revealed At', type: 'datetime' }),
          ] }),
          defineField({ name: 'viewingOutcome', title: 'Viewing Outcome · ผลนัด', type: 'object', fields: [
            defineField({ name: 'attended', title: 'Attended', type: 'boolean' }),
            defineField({ name: 'result',   title: 'Result',   type: 'string', options: { list: ['take', 'liked', 'thinking', 'no', 'closed'] } }),
            defineField({ name: 'reason',   title: 'Reason (เมื่อไม่เอา)', type: 'string', options: { list: ['price', 'decor', 'floor', 'size', 'other'] } }),
            defineField({ name: 'followUpAt', title: 'Next Follow-up', type: 'date' }),
          ] }),
          defineField({ name: 'voucherCode', title: 'Voucher Code', type: 'string', readOnly: true }),
          defineField({ name: 'negotiation', title: 'Negotiation · ต่อรอง', type: 'array', of: [{
            type: 'object', name: 'negRound',
            fields: [
              defineField({ name: 'by',     title: 'By',     type: 'string', options: { list: ['customer', 'caretaker'] } }),
              defineField({ name: 'amount', title: 'Amount ฿', type: 'number' }),
              defineField({ name: 'round',  title: 'Round',  type: 'number' }),
              defineField({ name: 'at',     title: 'At',     type: 'datetime' }),
            ],
            preview: {
              select: { by: 'by', amount: 'amount', round: 'round' },
              prepare: ({ by, amount, round }: { by?: string; amount?: number; round?: number }) => ({
                title: `รอบ ${round ?? '?'} · ${by === 'caretaker' ? 'ผู้ดูแล' : 'ลูกค้า'} — ฿${(amount ?? 0).toLocaleString()}`,
              }),
            },
          }] }),
        ],
        preview: {
          select: { ref: 'unitRef', label: 'unitLabel', project: 'project', status: 'status', d: 'appointment.requestedDate', t: 'appointment.requestedTime', booking: 'bookingRef' },
          prepare: ({ ref, label, project, status, d, t, booking }: any) => {
            const S: Record<string, string> = { new: '🆕', contacted: '📞', qualified: '✅', won: '🏆', lost: '❌', cancelled: '🚫' }
            return {
              title:    `${S[status ?? 'new'] ?? ''} ${[ref, label].filter(Boolean).join(' · ') || project || 'Room'}`.trim(),
              subtitle: [project, [d, t].filter(Boolean).join(' '), booking].filter(Boolean).join(' · '),
            }
          },
        },
      }],
    }),


    defineField({
      group:    'viewing',
      name:     'bookingRef',
      hidden: ({ value }: any) => !value,   // old one-room field — kept only for leads not moved to Rooms & Viewings
      title:    'Booking No. · เลขใบนัด',
      type:     'string',
      readOnly: true,
      description: 'ออกตอนสร้างนัด ใช้อ้างอิงกับลูกค้าและเจ้าของห้อง — เอเจนต์คนเดียวนัดห้องเดียวกันได้หลายรอบ รหัสห้องจึงแยกนัดไม่ได้',
    }),

    defineField({
      group:    'viewing',
      name:     'submissionId',
      hidden: ({ value }: any) => !value,   // old one-room field — kept only for leads not moved to Rooms & Viewings
      title:    'Submission ID',
      type:     'string',
      readOnly: true,
      description: 'One kiosk scan with several rooms fans out to several leads sharing this id.',
    }),

    defineField({
      group:       'viewing',
      name:        'appointment',
      hidden: ({ value }: any) => !value,   // old one-room field — kept only for leads not moved to Rooms & Viewings
      title:       'Appointment · นัดชม',
      type:        'object',
      description: 'Written by the LINE bot — requested slot, proposed alternatives, confirmation.',
      fields: [
        defineField({ name: 'requestedDate', title: 'Requested Date', type: 'date' }),
        defineField({ name: 'requestedTime', title: 'Requested Time', type: 'string' }),
        defineField({ name: 'proposedSlots', title: 'Proposed Alternatives', type: 'array',
          of: [{ type: 'string' }], description: '"2026-09-13 16:00" strings — offered when the requested slot is not free.' }),
        defineField({ name: 'confirmedAt',       title: 'Confirmed At', type: 'datetime' }),
        defineField({ name: 'contactRevealedAt', title: 'Contact Revealed At', type: 'datetime',
          description: 'Customer contact is revealed ONLY on confirm — this is the audit stamp.' }),
      ],
    }),

    defineField({
      group: 'viewing',
      name:  'viewingOutcome',
      hidden: ({ value }: any) => !value,   // old one-room field — kept only for leads not moved to Rooms & Viewings
      title: 'Viewing Outcome · ผลนัด',
      type:  'object',
      fields: [
        defineField({ name: 'attended', title: 'Attended', type: 'boolean' }),
        defineField({ name: 'result',   title: 'Result',   type: 'string',
          options: { list: ['liked', 'thinking', 'no', 'closed'] } }),
        defineField({ name: 'reason',   title: 'Reason (เมื่อไม่เอา)', type: 'string',
          options: { list: ['price', 'decor', 'floor', 'size', 'other'] } }),
        defineField({ name: 'followUpAt', title: 'Next Follow-up', type: 'date' }),
      ],
    }),

    defineField({
      group:       'viewing',
      name:        'voucherCode',
      hidden: ({ value }: any) => !value,   // old one-room field — kept only for leads not moved to Rooms & Viewings
      title:       'Voucher Code',
      type:        'string',
      readOnly:    true,
      description: 'ออกให้อัตโนมัติเมื่อยืนยันผลตรงกันทั้งสองฝั่ง — ฿200 ใช้กับร้านในเครือของตึกนั้น',
    }),

    defineField({
      group:       'viewing',
      name:        'negotiation',
      hidden: ({ value }: any) => !(value as any[] | undefined)?.length,   // old one-room field — kept only for leads not moved to Rooms & Viewings
      title:       'Negotiation · ต่อรอง',
      type:        'array',
      description: 'ทุกข้อเสนอถูกบันทึก — ฐานข้อมูลราคาปิดจริง vs ราคาประกาศ (สูงสุด 3 รอบ)',
      of: [{
        type: 'object',
        name: 'negRound',
        fields: [
          defineField({ name: 'by',     title: 'By',     type: 'string', options: { list: ['customer', 'caretaker'] } }),
          defineField({ name: 'amount', title: 'Amount ฿', type: 'number' }),
          defineField({ name: 'round',  title: 'Round',  type: 'number' }),
          defineField({ name: 'at',     title: 'At',     type: 'datetime' }),
        ],
        preview: {
          select: { by: 'by', amount: 'amount', round: 'round' },
          prepare: ({ by, amount, round }: { by?: string; amount?: number; round?: number }) => ({
            title: `รอบ ${round ?? '?'} · ${by === 'caretaker' ? 'ผู้ดูแล' : 'ลูกค้า'} — ฿${(amount ?? 0).toLocaleString()}`,
          }),
        },
      }],
    }),

    // ── Notes ─────────────────────────────────────────────────────────────────

    defineField({
      group:  'notes',
      name:   'notes',
      title:  'Notes',
      type:   'text',
      rows:   5,
    }),

  ],

  orderings: [
    { title: 'Lead type', name: 'leadTypeAsc', by: [{ field: 'leadType', direction: 'asc' }, { field: '_createdAt', direction: 'desc' }] },
    { title: 'Newest',    name: 'createdDesc', by: [{ field: '_createdAt', direction: 'desc' }] },
  ],

  preview: {
    select: {
      name:         'contactName',
      status:       'status',
      interestType: 'interestType',
      source:       'source',
      leadType:     'leadType',
    },
    prepare({ name, status, interestType, source, leadType }) {
      const statusEmoji: Record<string, string> = {
        new: '🆕', contacted: '📞', qualified: '✅', won: '🏆', lost: '❌',
      }
      const typeTag: Record<string, string> = {
        findCondo: '[Find a condo]', listProperty: '[List a property]', shop: '[Shop & services]', order: '[Order]',
      }
      const rs: Record<string, string> = { rent: 'Rent', sale: 'Sale', both: 'Rent + Sale' }
      return {
        title:    `${typeTag[leadType ?? 'findCondo'] ?? ''} ${name ?? '(No name)'}`.trim(),
        subtitle: [statusEmoji[status] ?? '', rs[interestType ?? ''] ?? '', source].filter(Boolean).join(' · '),
      }
    },
  },
})
