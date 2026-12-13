import { defineField, defineType }       from 'sanity'
import { ApprovalLockedBanner }          from '../components/ApprovalLockedBanner'
import { ProjectNameTranslateInput }     from '../components/ProjectNameTranslateInput'
import { AILookupInput }                 from '../components/AILookupInput'
import { AILookupNumberInput }           from '../components/AILookupNumberInput'
import type { StringInputProps }         from 'sanity'
import type { NumberInputProps }         from 'sanity'

// Per-field wrappers so fieldKey is baked in without runtime prop passing
const AddressInput      = (p: StringInputProps) => AILookupInput({ ...p, fieldKey: 'address',         multiline: true, rows: 2 })
const BtsInput          = (p: StringInputProps) => AILookupInput({ ...p, fieldKey: 'btsStation' })
const AreaInput         = (p: StringInputProps) => AILookupInput({ ...p, fieldKey: 'area' })
const DeveloperInput    = (p: StringInputProps) => AILookupInput({ ...p, fieldKey: 'developer' })
const CommonFeesInput   = (p: StringInputProps) => AILookupInput({ ...p, fieldKey: 'commonFees' })
const TelephoneInput    = (p: StringInputProps) => AILookupInput({ ...p, fieldKey: 'telephone' })
const CompletionYrInput = (p: NumberInputProps) => AILookupNumberInput({ ...p, fieldKey: 'completionYear' })
const ParkingInput      = (p: NumberInputProps) => AILookupNumberInput({ ...p, fieldKey: 'numberOfParking' })
const TotalUnitsInput   = (p: NumberInputProps) => AILookupNumberInput({ ...p, fieldKey: 'totalUnits' })
const GoogleMapInput    = (p: StringInputProps) => AILookupInput({ ...p, fieldKey: 'googleMapUrl' })

/**
 * Project Site — master record for a condo/property project.
 * Referenced by Contract documents.
 */
export default defineType({
  name: 'projectSite',
  title: 'Project Site',
  type: 'document',

  fields: [

    // ── Approval locked banner ────────────────────────────────────────────────
    defineField({
      name:       'approvalLockedBanner',
      title:      'Approval Lock',
      type:       'string',
      readOnly:   true,
      components: { input: ApprovalLockedBanner },
    }),

    defineField({
      name:  'projectEn',
      title: 'Project Name (EN)',
      type:  'string',
      readOnly: ({ document }) => (document?.approvalStatus as string) === 'approved',
      validation: Rule => Rule.required().custom(async (value, context) => {
        if (!value) return true
        const client   = (context as any).getClient({ apiVersion: '2024-01-01' })
        const docId    = (context.document as any)?._id ?? ''
        const existing = await client.fetch(
          `count(*[_type == "projectSite" && projectEn == $name && !(_id in [$id, "drafts." + $id])])`,
          { name: value, id: docId.replace(/^drafts\./, '') },
        )
        return existing === 0 ? true : `"${value}" already exists as a Project Site.`
      }),
    }),
    defineField({ name: 'projectTh', title: 'Project Name (TH)', type: 'string', readOnly: ({ document }) => (document?.approvalStatus as string) === 'approved', components: { input: ProjectNameTranslateInput } }),
    defineField({
      name: 'searchAliases',
      title: 'Search aliases',
      description: 'Names people actually type for this project in Facebook posts (Thai, English, short forms, common misspellings). The listing search scans Facebook groups by these words.',
      type: 'array',
      of: [{ type: 'string' }],
      options: { layout: 'tags' },
    }),
    defineField({ name: 'address',    title: 'Address',          type: 'text',   rows: 2, readOnly: ({ document }) => (document?.approvalStatus as string) === 'approved', components: { input: AddressInput } }),
    defineField({ name: 'addressEn', title: 'Address (English) — printed in the English contract', type: 'text', rows: 2 }),
    defineField({ name: 'btsStation', title: 'BTS / MRT Station', type: 'string', components: { input: BtsInput } }),
    defineField({
      name: 'meetingPoint', title: 'Meeting Point · จุดนัดพบ', type: 'string',
      description: 'ที่ที่ผู้ชมห้องกับผู้พาชมนัดเจอกัน — เขียนอย่างที่คนหน้าตึกจะเข้าใจ เช่น "ล็อบบี้ชั้น G ฝั่ง Tower A" หรือ "เคาน์เตอร์นิติ ชั้น 2". ปล่อยว่างได้ ระบบจะใช้ "ล็อบบี้" แทน',
      placeholder: 'ล็อบบี้ชั้น G',
    }),

    // Building photo — the face of this project wherever it is offered outside
    // the lobby: the LINE "หาห้อง" carousel today, the web board next. A card
    // with a photo is picked over a card without one; text-only cards read as
    // a list, not a place. One good exterior/lobby shot is enough.
    defineField({
      name: 'heroImage',
      title: 'รูปตึก (การ์ดใน LINE / เว็บ)',
      type: 'image',
      options: { hotspot: true },
      description: 'รูปด้านนอกหรือล็อบบี้ที่ดูออกว่าเป็นตึกไหน — แนวนอน กว้าง ≥1200px · ใช้เป็นรูปหน้าปกของโครงการนี้ทุกที่นอกจอ',
    }),
    // The building's own logo — shown on aquamx.co.th / app unit cards and the Facebook covers.
    defineField({
      name: 'logo',
      title: 'Logo',
      type: 'image',
      description: 'The building logo as received (any background).',
    }),
    defineField({
      name: 'logoOnDark',
      title: 'Logo (white, for dark backgrounds)',
      type: 'image',
      description: 'White logo on a transparent background (PNG) — used on dark cards such as the "Featured by aquamx" carousel. Leave empty and the card shows the project name instead.',
    }),
    // Photos the juristic person attached on the LINE intake form (/m/site) —
    // lobby / exterior shots for the site visit; the first one also becomes heroImage
    defineField({
      name: 'intakePhotos', title: 'รูปจากนิติ (ฟอร์ม LINE)', type: 'array',
      of: [{ type: 'image', options: { hotspot: true } }],
      description: 'ล็อบบี้ / ด้านนอกตึก ที่นิติแนบมาตอนกรอกข้อมูลโครงการเอง — ใช้ดูจุดวางจอก่อนเข้าสำรวจ',
      hidden: ({ value }) => !value || (value as unknown[]).length === 0,
    }),
    defineField({ name: 'area',       title: 'Area',              type: 'string', components: { input: AreaInput } }),
    defineField({
      name: 'aliases', title: 'Aliases · ชื่อเรียกอื่น', type: 'array', of: [{ type: 'string' }],
      description: 'ทุกสะกดที่โลกใช้เรียกตึกนี้ — ชื่อบนบอร์ด, ชื่อจาก portal ทั้ง 6 เจ้า, '
        + 'ชื่อที่เจ้าของพิมพ์เข้ามาเอง, คำที่สะกดผิดบ่อย · ระบบใช้จับคู่ชื่อที่พิมพ์เข้ามากับตึกนี้ '
        + '(เทียบแบบไม่สนตัวพิมพ์ วรรค หรือคำว่า The/เดอะ อยู่แล้ว — ใส่เฉพาะที่ต่างกันจริง)',
    }),
    defineField({
      name: 'commonName', title: 'Common Name · ชื่อที่คนเรียกจริง', type: 'string',
      description: 'ชื่อสั้นที่ลูกบ้านและตลาดใช้ เช่น "Park 24" ขณะที่ชื่อเต็มคือ '
        + '"Park Origin Phrom Phong: Park 24 (Phase 1)" — ใช้แสดงผลและใช้จับคู่',
    }),
    defineField({
      name: 'partOf', title: 'Part of · เป็นเฟส/อาคารของ', type: 'reference',
      to: [{ type: 'projectSite' }],
      description: 'ตึกเดียวกันแต่แยกนิติ/แยกเฟสตอนขออนุมัติ — ชี้มาที่ใบหลัก '
        + 'ระบบจะถือว่าเป็นตึกเดียวกันเวลาคนพิมพ์ชื่อ แต่สายขออนุมัติยังแยกกันตามจริง',
    }),
    defineField({ name: 'googleMapUrl', title: 'Google Map URL', type: 'url', components: { input: GoogleMapInput } }),
    defineField({
      name: 'location', title: 'Map location', type: 'geopoint',
      description: 'Pin of the building for the public building page map (with the nearest BTS/MRT stations). '
        + 'Drop the pin on the building itself; Google Maps → right-click the building → the first line is "lat, lng".',
    }),
    defineField({
      name: 'nearbyPlaces', title: 'Nearby places', type: 'array',
      description: 'Well-known places near the building (mall, supermarket, hospital, international school, park). '
        + 'Used in listing captions, the website and bot answers, so every channel says the same thing. '
        + 'Distance is a straight line from the Map location, in metres.',
      of: [{
        type: 'object', name: 'nearbyPlace',
        fields: [
          { name: 'name',      title: 'Name (English)', type: 'string', validation: (R: any) => R.required() },
          { name: 'nameTh',    title: 'Name (Thai)',    type: 'string' },
          { name: 'category',  title: 'Category',       type: 'string', options: { list: [
            { title: 'Mall / department store', value: 'mall' },
            { title: 'Supermarket',             value: 'supermarket' },
            { title: 'Hospital',                value: 'hospital' },
            { title: 'International school',    value: 'school' },
            { title: 'Park',                    value: 'park' },
            { title: 'Office building',         value: 'office' },
            { title: 'MICHELIN-starred restaurant', value: 'michelin' },
            { title: 'Nightlife (bars & pubs)', value: 'nightlife' },
            { title: '5-star hotel',            value: 'hotel' },
            { title: 'Other',                   value: 'other' },
          ] } },
          { name: 'distanceM', title: 'Distance (m, straight line)', type: 'number' },
          { name: 'source',    title: 'Source', type: 'string' },
          { name: 'location',  title: 'Location (pin of the place)', type: 'geopoint' },
          { name: 'googleMapsUrl', title: 'Google Maps link', type: 'url',
            description: 'Optional. Empty = the website links to a Google Maps search for the name.' },
          { name: 'michelinStars', title: 'MICHELIN Stars', type: 'number', options: { list: [1, 2, 3] },
            hidden: ({ parent }: any) => parent?.category !== 'michelin' },
          { name: 'michelinYear', title: 'MICHELIN Guide edition (year)', type: 'number',
            hidden: ({ parent }: any) => parent?.category !== 'michelin' },
          { name: 'michelinUrl', title: 'MICHELIN Guide page', type: 'url',
            hidden: ({ parent }: any) => parent?.category !== 'michelin' },
          { name: 'fbPageName', title: 'Facebook page to tag (exact page name)', type: 'string',
            description: 'Official Facebook page of this place, exactly as the @ suggestions show it. Empty = never tag this place.' },
        ],
        preview: {
          select: { title: 'name', category: 'category', distanceM: 'distanceM' },
          prepare: ({ title, category, distanceM }: any) => ({
            title,
            subtitle: [category, distanceM != null ? distanceM + ' m' : null].filter(Boolean).join(' · '),
          }),
        },
      }],
    }),
    defineField({
      name: 'fbCheckinPlace', title: 'Facebook check-in place', type: 'object',
      description: 'The Facebook place to tag when aquamx posts a unit of this building on the page. '
        + 'Must be the building itself, never another agent\'s page. Empty = post without a check-in.',
      fields: [
        { name: 'name',      title: 'Place name (exactly as Facebook shows it)', type: 'string' },
        { name: 'address',   title: 'Address line shown under the name',         type: 'string' },
        { name: 'url',       title: 'Facebook place URL',                        type: 'url' },
        { name: 'checkedAt', title: 'Checked on',                                type: 'date' },
        { name: 'note',      title: 'Note',                                      type: 'string' },
      ],
    }),
    defineField({ name: 'totalUnits',        title: 'Total Units',    type: 'number', components: { input: TotalUnitsInput } }),
    defineField({ name: 'floors',            title: 'Floors',         type: 'number', description: 'Number of floors of the building (tallest tower if more than one).' }),
    defineField({ name: 'numberOfBuildings', title: 'No. of Buildings', type: 'number' }),
    defineField({
      name: 'buildings', title: 'ชื่ออาคาร · Building names', type: 'array', of: [{ type: 'string' }],
      description: 'โครงการที่มีหลายอาคาร ใส่ชื่อที่ลูกบ้านใช้เรียกจริง เช่น A / B / Tower 1 · '
        + 'ระบบจะถามเจ้าของห้องว่าอยู่อาคารไหน เฉพาะโครงการที่กรอกช่องนี้ไว้มากกว่า 1 ชื่อ '
        + '(ปล่อยว่าง = ไม่ถาม)',
    }),
    defineField({ name: 'numberOfParking',   title: 'No. of Parking', type: 'number', components: { input: ParkingInput } }),
    defineField({ name: 'commonFees',        title: 'Common Fees',    type: 'string', description: 'e.g. "50 baht/sqm/month"', components: { input: CommonFeesInput } }),
    defineField({ name: 'totalProjectArea',          title: 'Total Project Area',          type: 'string', description: 'e.g. "2,400 sqm"' }),
    defineField({ name: 'developer',      title: 'Developer',       type: 'string', components: { input: DeveloperInput } }),
    defineField({ name: 'completionYear', title: 'Completion Year', type: 'number', components: { input: CompletionYrInput } }),
    defineField({ name: 'percentSold',               title: '% Sold',                      type: 'number' }),
    defineField({ name: 'ownerOccupiedRented',       title: 'Owner Occupied & Rented',     type: 'string' }),
    // Pet rule of the building (juristic person). Offer a unit to a pet seeker only if BOTH this and the unit's ownerPetPolicy are 'allowed'.
    defineField({ name: 'petPolicy', title: 'Pets allowed in building', type: 'string', initialValue: 'unknown',
      options: { list: [{ title: 'Allowed', value: 'allowed' }, { title: 'Not allowed', value: 'notAllowed' }, { title: 'Unknown', value: 'unknown' }], layout: 'radio', direction: 'horizontal' } }),
    defineField({ name: 'petPolicyNote', title: 'Pet rule note', type: 'string', description: 'e.g. "small dogs/cats only, max 2, pet floor 8-10" + source' }),
    // Building facilities shown as icons at the bottom right of the public building page photo
    // (pet friendly comes from petPolicy == 'allowed'). Tick only what a source confirms.
    defineField({
      name: 'facilities', title: 'Facilities (icons on the building page)', type: 'array', of: [{ type: 'string' }],
      options: { list: [
        { title: 'EV charger', value: 'evCharger' },
        { title: 'Pool', value: 'pool' },
        { title: 'Gym', value: 'gym' },
        { title: 'Co-working', value: 'coworking' },
        { title: 'Wheelchair access', value: 'wheelchair' },
      ], layout: 'grid' },
      description: 'Each ticked item shows as an icon on the building page. Tick only what a source confirms and write the source below.',
    }),
    defineField({ name: 'facilitiesSource', title: 'Facilities source', type: 'text', rows: 2, description: 'Where the facilities and pet rule came from (URL + date checked).' }),
    defineField({ name: 'competitionAtSite',         title: 'Competition at Site',         type: 'text',   rows: 2 }),
    defineField({ name: 'contactPerson',             title: 'Contact Person',              type: 'string' }),
    defineField({ name: 'telephone', title: 'Telephone', type: 'string', components: { input: TelephoneInput } }),
    defineField({ name: 'propertyManagementCompany', title: 'Property Management Company', type: 'string' }),
    defineField({ name: 'emailAddress',              title: 'Email Address',               type: 'string' }),
    defineField({
      name:         'correspondenceLang',
      title:        'Correspondence Language',
      type:         'string',
      initialValue: 'th',
      options: { list: [
        { title: 'Thai only',       value: 'th'    },
        { title: 'Thai + English',  value: 'th_en' },
      ], layout: 'radio', direction: 'horizontal' },
      description: 'Default language of e-mails sent to this juristic person. Thai is always included — English is added for foreign-managed projects.',
    }),
    defineField({
      name:        'landlord',
      title:       'Landlord / Property Owner (Party)',
      type:        'reference',
      to:          [{ type: 'party' }],
      description: 'Link to a Party record for this landlord. Create the party first under CRM → Parties.',
    }),
    defineField({
      name:        'leasingAgent',
      title:       'Leasing Agent (Party)',
      type:        'reference',
      to:          [{ type: 'party' }],
      options:     { filter: '"leasingAgent" in partyRole' },
      description: 'The leasing agent who brought this project in via the LINE OA ("menu"). Set by the bot; change here to reassign.',
    }),
    defineField({
      name:        'pipelineStage',
      title:       'Pipeline Stage',
      type:        'string',
      description: 'Controlled by the approval workflow. Read-only — use the action buttons to change.',
      readOnly:    true,
      options:  { list: [
        { title: '📝 Site Created',        value: 'site_created'        },
        { title: '🔵 Site Review',         value: 'site_review'         },
        { title: '🔴 Site Rejected',       value: 'site_rejected'       },
        { title: '✅ Site Approved',        value: 'approved'            },
        { title: '⏳ Quotation Pending',    value: 'quotation_pending'   },
        { title: '🟢 Quotation Approved',  value: 'quotation_approved'  },
        { title: '⏳ Contract Pending',    value: 'contract_pending'    },
        { title: '🟠 Contract Approved',   value: 'contract_approved'   },
        { title: '✅ Active',              value: 'active'              },
        { title: '🔴 Terminated',          value: 'terminated'          },
      ]},
      initialValue: 'site_created',
    }),
    defineField({ name: 'approvalStatus',       title: 'Approval Status',        type: 'string',   hidden: true }),
    defineField({ name: 'approvalResetReason',  title: 'Reset Reason',           type: 'string',   hidden: true }),
    defineField({ name: 'approvedAt',           title: 'Approved At',            type: 'datetime', hidden: true }),
    defineField({ name: 'lastApprovalSnapshot', title: 'Last Approval Snapshot', type: 'string',   hidden: true, readOnly: true }),
    defineField({ name: 'notificationEmail',    title: 'Notification Email',     type: 'string',   hidden: true }),
  ],

  preview: {
    select: { title: 'projectEn', stage: 'pipelineStage', approvalStatus: 'approvalStatus' },
    prepare({ title, stage, approvalStatus }) {
      const labels: Record<string, string> = {
        site_created:        '📝 Site Created',
        site_review:         '🔵 Site Review',
        site_rejected:       '🔴 Site Rejected',
        approved:            '✅ Site Approved',
        quotation_pending:   '⏳ Quotation Pending',
        quotation_approved:  '🟢 Quotation Approved',
        contract_pending:    '⏳ Contract Pending',
        contract_approved:   '🟠 Contract Approved',
        active:              '✅ Active',
        terminated:          '🔴 Terminated',
      }
      // Backfill: old records approved before pipelineStage tracking was added
      const effectiveStage = (stage === 'site_created' && approvalStatus === 'approved')
        ? 'approved'
        : stage
      return {
        title:    title ?? '(Untitled)',
        subtitle: labels[effectiveStage] ?? '📝 Site Created',
      }
    },
  },
})
