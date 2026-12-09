import { defineType, defineField, defineArrayMember } from 'sanity'

/**
 * Peer — businesses doing something like aquamx (condo-lobby screens,
 * elevator media, leasing kiosks, building apps), mostly abroad.
 *
 * Kept so research is done once: every figure carries its source link and
 * the date it was checked, and later findings go into `updates` instead of
 * overwriting what was there.
 */
export default defineType({
  name:  'peer',
  title: 'Peer',
  type:  'document',

  groups: [
    { name: 'identity', title: 'Identity', default: true },
    { name: 'business', title: 'Business' },
    { name: 'compare',  title: 'vs aquamx' },
    { name: 'scale',    title: 'Scale' },
    { name: 'updates',  title: 'Updates' },
  ],

  fields: [
    // ── Identity ──────────────────────────────────────────────────────────
    defineField({ group: 'identity', name: 'name', title: 'Name', type: 'string',
      validation: R => R.required() }),
    defineField({ group: 'identity', name: 'country', title: 'Country', type: 'string' }),
    defineField({ group: 'identity', name: 'city', title: 'City / region', type: 'string' }),
    defineField({ group: 'identity', name: 'website', title: 'Website', type: 'url' }),
    defineField({ group: 'identity', name: 'foundedYear', title: 'Founded (year)', type: 'number' }),
    defineField({ group: 'identity', name: 'status', title: 'Status', type: 'string',
      initialValue: 'watching',
      options: { layout: 'radio', direction: 'horizontal', list: [
        { title: 'Watching',     value: 'watching' },
        { title: 'Acquired',     value: 'acquired' },
        { title: 'Closed down',  value: 'closed' },
      ] },
    }),
    defineField({ group: 'identity', name: 'logo', title: 'Logo', type: 'image' }),
    defineField({ group: 'identity', name: 'screenshots', title: 'Screenshots', type: 'array',
      of: [defineArrayMember({ type: 'image', options: { hotspot: true },
        fields: [defineField({ name: 'caption', title: 'Caption', type: 'string' })] })],
    }),

    // ── Business ──────────────────────────────────────────────────────────
    defineField({ group: 'business', name: 'businessTypes', title: 'Business type', type: 'array',
      of: [defineArrayMember({ type: 'string' })],
      options: { list: [
        { title: 'Condo lobby screen',          value: 'lobbyScreen' },
        { title: 'Elevator / building media',   value: 'elevatorMedia' },
        { title: 'Leasing / sales kiosk',       value: 'leasingKiosk' },
        { title: 'Building directory / wayfinding', value: 'directory' },
        { title: 'Building management app',     value: 'buildingApp' },
        { title: 'Other',                       value: 'other' },
      ] },
    }),
    defineField({ group: 'business', name: 'touchScreen', title: 'Touch screen', type: 'boolean' }),
    defineField({ group: 'business', name: 'revenueModel', title: 'Revenue model', type: 'array',
      of: [defineArrayMember({ type: 'string' })],
      options: { list: [
        { title: 'Advertising',            value: 'ads' },
        { title: 'Subscription from building', value: 'buildingSubscription' },
        { title: 'Hardware sale',          value: 'hardware' },
        { title: 'Listing fee',            value: 'listingFee' },
        { title: 'Commission',             value: 'commission' },
        { title: 'Commerce / orders',      value: 'commerce' },
      ] },
    }),
    defineField({ group: 'business', name: 'summary', title: 'What they do', type: 'text', rows: 3 }),

    // ── vs aquamx ─────────────────────────────────────────────────────────
    defineField({ group: 'compare', name: 'features', title: 'Features they have', type: 'array',
      of: [defineArrayMember({ type: 'string' })],
      options: { list: [
        { title: 'Unit listings (rent / sale)',   value: 'listings' },
        { title: 'Ads sold to brands',            value: 'ads' },
        { title: 'Ordering / payment on screen',  value: 'commerce' },
        { title: 'AI',                            value: 'ai' },
        { title: 'Juristic / building notices',   value: 'notices' },
        { title: 'Phone handoff (QR / app)',      value: 'phoneHandoff' },
        { title: 'Residents can post',            value: 'residentPosts' },
      ] },
    }),
    defineField({ group: 'compare', name: 'differences', title: 'How they differ from aquamx', type: 'text', rows: 3 }),
    defineField({ group: 'compare', name: 'ideas', title: 'Ideas worth borrowing', type: 'text', rows: 3 }),

    // ── Scale ─────────────────────────────────────────────────────────────
    defineField({ group: 'scale', name: 'screens', title: 'Screens', type: 'number' }),
    defineField({ group: 'scale', name: 'buildings', title: 'Buildings', type: 'number' }),
    defineField({ group: 'scale', name: 'notableClients', title: 'Notable clients / buildings', type: 'array',
      of: [defineArrayMember({ type: 'string' })] }),
    defineField({ group: 'scale', name: 'scaleSourceUrl', title: 'Source of these figures', type: 'url' }),
    defineField({ group: 'scale', name: 'scaleCheckedAt', title: 'Figures checked on', type: 'date' }),

    // ── Updates ───────────────────────────────────────────────────────────
    defineField({ group: 'updates', name: 'updates', title: 'Updates (newest first)', type: 'array',
      description: 'Add a new row for each finding — never overwrite an older one.',
      of: [defineArrayMember({
        type: 'object', name: 'peerUpdate',
        fields: [
          defineField({ name: 'date',      title: 'Date',      type: 'date', validation: R => R.required() }),
          defineField({ name: 'note',      title: 'What we found', type: 'text', rows: 2, validation: R => R.required() }),
          defineField({ name: 'sourceUrl', title: 'Source',    type: 'url' }),
        ],
        preview: { select: { title: 'note', subtitle: 'date' } },
      })],
    }),
  ],

  orderings: [
    { title: 'Name', name: 'nameAsc', by: [{ field: 'name', direction: 'asc' }] },
  ],

  preview: {
    select: { title: 'name', country: 'country', city: 'city', media: 'logo' },
    prepare: ({ title, country, city, media }) => ({
      title,
      subtitle: [city, country].filter(Boolean).join(', '),
      media,
    }),
  },
})
