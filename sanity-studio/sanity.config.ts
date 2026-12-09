import { defineConfig, definePlugin } from 'sanity'
import { structureTool } from 'sanity/structure'
import { visionTool } from '@sanity/vision'
import { schemaTypes } from './schemas'
import { FORM_TYPES as LEGAL_FORM_TYPES } from './schemas/legalForm'
import unitSource from './schemas/unitSource'
import listing from './schemas/listing'
import { ListingSplitTool } from './tools/ListingSplitTool'
import { initPlaylistAction }    from './actions/initPlaylistAction'
import { ProjectPublishAction } from './actions/projectPublishAction'
import { AddToPlaylistAction }  from './actions/addToPlaylistAction'
import { MediaPublishAction }   from './actions/mediaPublishAction'
import { DocumentOverview }     from './views/DocumentOverview'
import { MediaOverview }        from './views/MediaOverview'
import { OfferOverview }        from './views/OfferOverview'
import { ProviderOverview }     from './views/ProviderOverview'
import { OfferWebPreview }      from './views/WebPreview'
import { QuotationPreview }     from './views/QuotationPreview'
import { QuotationSendView }    from './views/QuotationSendView'
import { AILookupAction }      from './actions/AILookupAction'
import { AIPartyLookupAction } from './actions/AIPartyLookupAction'
import { MarkAsSignedAction }             from './actions/MarkAsSignedAction'
import { ProtectedProjectDeleteAction }  from './actions/ProtectedProjectDeleteAction'
import { SuspendProjectAction, ReactivateProjectAction, TerminateProjectAction } from './actions/ProjectStatusActions'
import { CreatePartyFromContractAction } from './actions/CreatePartyFromContractAction'
import { ImportFromContractAction }      from './actions/ImportFromContractAction'
import { NewRevisionAction, LoadTemplateAction } from './actions/AdContractActions'
import { GenerateView }         from './views/GenerateView'
import { ApprovalView }         from './views/ApprovalView'
import { ActivityView }         from './views/ActivityView'
import { InstallationOverview }  from './views/InstallationOverview'
import { AssetRegisterView }     from './components/AssetRegisterView'
import { AssetRegisterListPane } from './components/AssetRegisterListPane'
import { PartyOverview }        from './views/PartyOverview'
import { LeadOverview }              from './views/LeadOverview'
import { SaleOpportunityOverview }  from './views/SaleOpportunityOverview'
import { PlaylistView }            from './views/PlaylistView'
import { DirectoryView }           from './views/DirectoryView'
import { FinancialStatementView }  from './components/FinancialStatementView'
import { FiscalYearListPane }      from './components/FiscalYearListPane'
import { LedgerListPane }          from './components/LedgerListPane'
import { LedgerOverview }         from './components/LedgerOverview'
import { AccountCodeTreeView }    from './tools/AccountCodeTreeView'
import { HowToTool }            from './tools/HowToTool'
import { DashboardTool }        from './tools/DashboardTool'
import { ContentTool }          from './tools/ContentTool'
import { MarketIntelTool }      from './tools/MarketIntelTool'
import { HealthTool }           from './tools/HealthTool'
import {
  DashboardIcon, RocketIcon, ActivityIcon, HelpCircleIcon,
  BarChartIcon,
} from '@sanity/icons'
import { accessControlPlugin, accessStore } from './plugins/accessControl'
import { paneWidthOverride }               from './plugins/paneWidthOverride'
import { installApiKey }                   from './utils/installApiKey'

// Sign every call to the handoff API before any component can fire one.
installApiKey()

const howToPlugin = definePlugin({
  name: 'how-to-guide',
  tools: [
    {
      name:      'how-to',
      title:     'How-To Guide',
      icon:      HelpCircleIcon,
      component: HowToTool,
    },
  ],
})

const dashboardPlugin = definePlugin({
  name: 'ops-dashboard',
  // Menu order: ops overview → content workflow → market → screens. "จอ" holds
  // both screen pages (สถานะ + การใช้งาน) — they were two top-level tabs plus a
  // dead Yodeck-e-mail page until 2026-09-18. Party Migration was a one-time
  // contract→party backfill — retired from the menu (file kept in git history).
  tools: [
    {
      name:      'dashboard',
      title:     'Dashboard',
      icon:      DashboardIcon,
      component: DashboardTool,
    },
    {
      name:      'content',
      title:     'Content',
      icon:      RocketIcon,
      component: ContentTool,
    },
    {
      name:      'market-intel',
      title:     'Market Intel',
      icon:      BarChartIcon,
      component: MarketIntelTool,
    },
    {
      name:      'health',   // url stays /health so old bookmarks keep working
      title:     'Screen Health',
      icon:      ActivityIcon,
      component: HealthTool,
    },
  ],
})

const PROJECT_ID = 'awjj9g8u'
const DATASET    = 'production'

export default defineConfig([{
  name: 'vertical-signage-studio',
  title: 'Vertical Signage CMS',
  basePath: '/studio',

  projectId: PROJECT_ID,
  dataset:   DATASET,

  plugins: [
    paneWidthOverride(),
    accessControlPlugin(),
    structureTool({
      // Every document opens in read-only Overview by default.
      // The user clicks the "Edit" tab to make changes.
      // Exception: the categoryConfig singleton skips Overview and shows the form directly.
      defaultDocumentNode: (S, { schemaType }) => {
        if (schemaType === 'categoryConfig' || schemaType === 'ratecard' || schemaType === 'aquamxContact' || schemaType === 'lineKeywords') {
          return S.document().views([S.view.form().id('edit').title('Edit')])
        }
        if (schemaType === 'contract') {
          return S.document().views([
            S.view.component(DocumentOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
            S.view.component(ApprovalView).id('approval').title('Approval'),
            S.view.component(GenerateView).id('generate').title('Generate'),
            S.view.component(ActivityView).id('activity').title('Activity'),
          ])
        }
        if (schemaType === 'projectSite') {
          return S.document().views([
            S.view.component(DocumentOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
            S.view.component(ApprovalView).id('approval').title('Approval'),
            S.view.component(ActivityView).id('activity').title('Activity'),
          ])
        }
        if (schemaType === 'provider') {
          return S.document().views([
            S.view.component(ProviderOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
          ])
        }
        if (schemaType === 'offer') {
          return S.document().views([
            S.view.component(OfferOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
            S.view.component(OfferWebPreview).id('web').title('หน้าเว็บ (ลูกค้า)'),
          ])
        }
        if (schemaType === 'media') {
          return S.document().views([
            S.view.component(MediaOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
          ])
        }
        if (schemaType === 'party') {
          return S.document().views([
            S.view.component(PartyOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
          ])
        }
        if (schemaType === 'lead') {
          return S.document().views([
            S.view.component(LeadOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
          ])
        }
        if (schemaType === 'saleOpportunity') {
          return S.document().views([
            S.view.component(SaleOpportunityOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
          ])
        }
        if (schemaType === 'quotation' || schemaType === 'adContract') {
          return S.document().views([
            S.view.form().id('edit').title('Edit'),
            S.view.component(QuotationPreview).id('preview').title('Customer view / PDF'),
            S.view.component(QuotationSendView).id('send').title('Send'),
          ])
        }
        if (schemaType === 'procurement') {
          return S.document().views([
            S.view.component(DocumentOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
            S.view.component(ApprovalView).id('approval').title('Approval'),
            S.view.component(GenerateView).id('generate').title('Generate'),
          ])
        }
        if (schemaType === 'payment') {
          return S.document().views([
            S.view.component(DocumentOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
            S.view.component(ApprovalView).id('approval').title('Approval'),
            S.view.component(ActivityView).id('activity').title('Activity'),
          ])
        }
        if (schemaType === 'financialStatement') {
          return S.document().views([
            S.view.component(FinancialStatementView).id('fs-view').title('Statements'),
            S.view.form().id('edit').title('Documents'),
          ])
        }
        if (schemaType === 'assetRegister') {
          return S.document().views([
            S.view.component(AssetRegisterView).id('register').title('Asset Register'),
            S.view.form().id('edit').title('Settings'),
          ])
        }
        if (schemaType === 'installation') {
          return S.document().views([
            S.view.component(InstallationOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
            S.view.component(ActivityView).id('activity').title('Activity'),
          ])
        }
        if (schemaType === 'project') {
          return S.document().views([
            S.view.component(DocumentOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
            S.view.component(DirectoryView).id('directory').title('Directory'),
            S.view.component(ActivityView).id('activity').title('Activity'),
          ])
        }
        if (schemaType === 'ledger') {
          return S.document().views([
            S.view.component(LedgerOverview).id('overview').title('Overview'),
            S.view.form().id('edit').title('Edit'),
          ])
        }
        return S.document().views([
          S.view.component(DocumentOverview).id('overview').title('Overview'),
          S.view.form().id('edit').title('Edit'),
        ])
      },

      structure: (S, context) => {
        const email   = context.currentUser?.email?.toLowerCase() ?? ''
        const isAdmin = context.currentUser?.roles?.some(r => r.name === 'administrator') ?? false

        // `can(id)` — true if this user is allowed to see the section
        const can = (id: string) =>
          isAdmin || !accessStore.loaded || (accessStore.config[email] ?? []).includes(id)

        // ── Helper: grouped folder ─────────────────────────────────────────
        const group = (id: string, title: string, icon: string, children: any[]) =>
          S.listItem()
            .id(id)
            .title(`${icon}  ${title}`)
            .child(S.list().title(title).items(children.filter(Boolean)))

        // Rent Space — one sub-list per lifecycle stage so quotations, contracts,
        // signed leases and terminated leases are easy to tell apart at a glance.
        const NOT_TERMINATED = 'terminationStatus != "terminated"'
        const rentSpaceList = (id: string, title: string, where: string) =>
          S.listItem()
            .id(id)
            .title(title)
            .child(
              S.documentList()
                .id(`${id}-list`)
                .title(title)
                .schemaType('contract')
                .filter(`_type == "contract" && (${where})`)
                .defaultOrdering([{ field: 'quotationNumber', direction: 'desc' }])
                .initialValueTemplates([S.initialValueTemplateItem('contract')])
                .canHandleIntent((name, params) => name === 'edit' && params.type === 'contract')
            )

        // Build each section conditionally; filter out falsy entries
        const items = [

          // ── Digital Signage ────────────────────────────────────────────────
          (can('project') || can('playlist') || can('media') || can('offer') || can('provider') || can('categoryConfig') || can('ratecard') || can('unitBoard')) &&
          group('digital-signage', 'Digital Signage', '🖥', [
            can('project')  && S.documentTypeListItem('project').title('Projects'),
            can('playlist') && S.listItem()
              .id('playlist')
              .title('Playlist')
              .child(
                S.documentTypeList('project')
                  .title('Playlist — Select Project')
                  .child(projectId =>
                    S.document()
                      .documentId(projectId)
                      .schemaType('project')
                      .views([
                        S.view.component(PlaylistView).id('playlist').title('Playlist'),
                      ])
                  )
              ),
            can('media')    && S.listItem()
              .id('media-library')
              .title('Media Library')
              .child(
                S.list().title('Media Library').items([
                  S.listItem()
                    .id('media-all')
                    .title('All Media')
                    .child(S.documentTypeList('media').title('All Media')),
                  S.listItem()
                    .id('media-by-project')
                    .title('By Project')
                    .child(
                      S.documentTypeList('project')
                        .title('Media — Select Project')
                        .filter('_type == "project" && isActive == true')
                        .child(projectId =>
                          S.documentList()
                            .id(`media-for-${projectId}`)
                            .title('Project Media')
                            .schemaType('media')
                            .filter('_type == "media" && references($projectId)')
                            .params({ projectId })
                            .canHandleIntent((name, params) =>
                              name === 'edit' && params.type === 'media'
                            )
                        )
                    ),
                ])
              ),
            S.divider(),
            can('offer')    && S.documentTypeListItem('offer').title('Offers'),
            can('provider') && S.documentTypeListItem('provider').title('Providers'),
            can('discountCode') && S.documentTypeListItem('discountCode').title('Discount Codes (โค้ดส่วนลด)'),
            // a new type id is in nobody's allowlist yet, so let whoever already
            // holds the global config reach this too rather than hiding it
            (can('aquamxContact') || can('categoryConfig')) && S.listItem()
              .title('aquamx Contact (ช่องทางติดต่อ)')
              .id('aquamxContact-global')
              .child(
                S.document()
                  .schemaType('aquamxContact')
                  .documentId('aquamxContact-global')
                  .title('aquamx Contact')
              ),
            // a new type id is in nobody's allowlist yet — same rule as aquamx Contact
            (can('lineKeywords') || can('categoryConfig')) && S.listItem()
              .title('Bot Rules')
              .id('line-keywords')
              .child(
                S.document()
                  .schemaType('lineKeywords')
                  .documentId('line-keywords')
                  .title('Bot Rules')
              ),
            can('categoryConfig') && S.listItem()
              .title('Global Category Config')
              .id('categoryConfig-global')
              .child(
                S.document()
                  .schemaType('categoryConfig')
                  .documentId('categoryConfig-global')
                  .title('Global Category Config')
              ),
            can('unitBoard') && S.documentTypeListItem('unitBoard').title('Unit Boards (จอราคาห้อง)'),
            can('ratecard') && S.listItem()
              .title('Rate Card (website)')
              .id('ratecard-sme')
              .child(
                S.document()
                  .schemaType('ratecard')
                  .documentId('ratecard-sme')
                  .title('Rate Card — SME')
              ),
            can('ratecard') && S.listItem()
              .title('Rate Card — Corporate (แพ็กเกจองค์กร)')
              .id('ratecard-corporate')
              .child(
                S.document()
                  .schemaType('ratecard')
                  .documentId('ratecard-corporate')
                  .title('Rate Card — Corporate')
              ),
            // Property listing rates (Full Service / Self-Listing) — read live
            // by the LINE owner flow. Kept apart from the shop GP commission
            // plan below; the two once shared a doc and it caused a mix-up.
            can('ratecard') && S.listItem()
              .title('Rate Card — Property (ค่าลงประกาศห้อง)')
              .id('ratecard-property')
              .child(
                S.document()
                  .schemaType('ratecard')
                  .documentId('ratecard-property')
                  .title('Rate Card — Property Listing')
              ),
            // Shop commission plans live in the same ratecard type (kind =
            // commission); "+" here pre-sets that kind via the template below.
            can('ratecard') && S.listItem()
              .title('Commission Plans (ค่าคอมร้านค้า)')
              .id('commission-plans')
              .child(
                S.documentTypeList('ratecard')
                  .title('แผนค่าคอมร้านค้า')
                  .filter('_type == "ratecard" && kind == "commission"')
                  .initialValueTemplates([S.initialValueTemplateItem('ratecard-commission')])
              ),
          ]),

          // ── Market Intelligence ────────────────────────────────────────────
          (can('unitProfile') || can('marketSnapshot')) &&
          group('market-intel', 'Market Intelligence', '📊', [
            can('unitProfile')    && S.documentTypeListItem('unitProfile').title('Unit Profiles (ห้องคัดขึ้นบอร์ด)'),
            can('marketSnapshot') && S.documentTypeListItem('marketSnapshot').title('Market Snapshots (สถิติตลาด)'),
            can('scrapeRound')    && S.documentTypeListItem('scrapeRound').title('Scrape Rounds (สรุปรอบเก็บข้อมูล)'),
            can('demandSource')   && S.documentTypeListItem('demandSource').title('Marketing Channels (groups & portals)'),
            can('peer')           && S.documentTypeListItem('peer').title('Peers (similar businesses)'),
          ]),

          // ── CRM ────────────────────────────────────────────────────────────
          (can('party') || can('lead') || can('saleOpportunity') || can('quotation') || can('adContract') || can('emailCampaign')) &&
          group('crm', 'CRM', '👥', [
            can('party')           && S.documentTypeListItem('party').title('Parties'),
            can('lead')            && S.listItem().title('Leads').id('leads').child(
              S.list().title('Leads').items([
                S.listItem().title('All leads').id('leads-all').child(S.documentTypeList('lead').title('All leads')),
                S.divider(),
                ...[['findCondo', '🔎 Find a condo'], ['listProperty', '🏠 List a property'], ['shop', '🏪 Shop & services'], ['order', '📦 Order']]
                  .map(([v, t]) => S.listItem().title(t).id(`leads-${v}`).child(
                    S.documentList().title(t).schemaType('lead')
                      .filter('_type == "lead" && leadType == $t').params({ t: v })
                      .defaultOrdering([{ field: '_createdAt', direction: 'desc' }]))),
              ])),
            can('saleOpportunity') && S.documentTypeListItem('saleOpportunity').title('Sale Opportunities'),
            can('quotation')       && S.documentTypeListItem('quotation').title('Quotations — ใบเสนอราคา'),
            can('adContract')      && S.documentTypeListItem('adContract').title('Ad Contracts — สัญญารับโฆษณา'),
            can('emailCampaign')   && S.documentTypeListItem('emailCampaign').title('Email Campaigns'),
          ]),

          // ── Projects ───────────────────────────────────────────────────────
          (can('projectSite') || can('contract') || can('serviceContract') || can('installation')) &&
          group('projects', 'Projects', '🏗', [
            can('projectSite')        && S.documentTypeListItem('projectSite').title('Project Sites'),
            can('contract')           && S.listItem()
              .id('rent-space')
              .title('Rent Space')
              .child(
                S.list().title('Rent Space').items([
                  rentSpaceList('rs-quotation',  '📝  Quotation (ใบเสนอราคา)',
                    `!defined(contractNumber) && ${NOT_TERMINATED}`),
                  rentSpaceList('rs-contract',   '📄  Contract (สัญญา)',
                    `defined(contractNumber) && signedStatus != "signed" && ${NOT_TERMINATED}`),
                  rentSpaceList('rs-signed',     '✅  Signed (ลงนามแล้ว)',
                    `signedStatus == "signed" && ${NOT_TERMINATED}`),
                  rentSpaceList('rs-terminated', '🔴  Terminated (ยกเลิกแล้ว)',
                    'terminationStatus == "terminated"'),
                ])
              ),
            can('serviceContract')    && S.documentTypeListItem('serviceContract').title('Service Contracts'),
            S.divider(),
            can('installation')       && S.documentTypeListItem('installation').title('Install & Activate'),
          ]),

          // ── Legal Forms — every legal wording, versioned, one schema ──────
          (can('adContract') || can('contract')) &&
          group('legal-forms', 'Legal Forms', '⚖️', [
            S.listItem().title('All forms').id('legal-all').child(
              S.documentTypeList('legalForm').title('All forms')
                .defaultOrdering([{ field: 'formType', direction: 'asc' }, { field: 'version', direction: 'desc' }])),
            S.divider(),
            ...LEGAL_FORM_TYPES.map(t => S.listItem().title(t.title).id(`legal-${t.value}`).child(
              S.documentList().title(t.short).schemaType('legalForm')
                .filter('_type == "legalForm" && formType == $t').params({ t: t.value })
                .defaultOrdering([{ field: 'version', direction: 'desc' }])
                .initialValueTemplates([S.initialValueTemplateItem(`legalForm-${t.value}`)]))),
          ]),

          // ── Finance ────────────────────────────────────────────────────────
          (can('payment') || can('procurement') || can('order') || can('customerOrder') || can('invoiceReceipt') || can('funding') || can('bankAccount') || can('subscription') || can('journalEntry') || can('asset') || can('assetRegister') || can('ledger') || can('financialStatement')) &&
          group('finance', 'Finance', '💰', [
            can('payment')           && S.documentTypeListItem('payment').title('Payments'),
            can('procurement')       && S.documentTypeListItem('procurement').title('Procurements'),
            can('order')             && S.documentTypeListItem('order').title('Orders — ขายพื้นที่จอ'),
            can('customerOrder')     && S.documentTypeListItem('customerOrder').title('Customer Orders — ลูกค้าซื้อจากร้าน'),
            can('invoiceReceipt')           && S.documentTypeListItem('invoiceReceipt').title('Invoices / Receipts'),
            can('funding')           && S.documentTypeListItem('funding').title('Funding'),
            S.divider(),
            can('bankAccount')       && S.documentTypeListItem('bankAccount').title('Bank Accounts · บัญชีบริษัท'),
            can('subscription')      && S.documentTypeListItem('subscription').title('Subscriptions · บริการรายเดือน'),
            S.divider(),
            can('journalEntry')       && S.documentTypeListItem('journalEntry').title('Journal Entries'),
            can('asset')              && S.documentTypeListItem('asset').title('Assets'),
            can('assetRegister')      && S.listItem().title('Asset Register').id('asset-register-pane').child(
              S.component(AssetRegisterListPane).id('asset-register-list').title('Asset Register')
            ),
            can('ledger')             && S.listItem().title('General Ledger').id('gl-pane').child(
              S.component(LedgerListPane).id('gl-list').title('General Ledger')
            ),
            can('financialStatement') && S.listItem().title('Financial Statements').id('fs-pane').child(
              S.component(FiscalYearListPane).id('fs-year-select').title('Select Period')
            ),
          ]),

          // ── Approvals ──────────────────────────────────────────────────────
          (can('approvalPosition') || can('approvalRule') || can('approvalRequest')) &&
          group('approvals', 'Approvals', '✅', [
            can('approvalRequest')  && S.documentTypeListItem('approvalRequest').title('Approval Requests'),
            S.divider(),
            can('approvalRule')     && S.documentTypeListItem('approvalRule').title('Approval Rules'),
            can('approvalPosition') && S.documentTypeListItem('approvalPosition').title('Approver Positions'),
          ]),

          // ── Operations ─────────────────────────────────────────────────────
          (can('contractType') || isAdmin) &&
          group('operations', 'Operations', '⚙️', [
            can('contractType') && S.documentTypeListItem('contractType').title('Process Setup'),
            S.divider(),
            isAdmin && S.listItem()
              .id('account-codes-tree')
              .title('Account Codes')
              .child(
                S.component(AccountCodeTreeView)
                  .id('account-codes-tree-pane')
                  .title('Account Codes')
              ),
            isAdmin && S.documentTypeListItem('accountCodeGroup').title('Account Code Groups'),
            isAdmin && S.documentTypeListItem('fiscalYearConfig').title('Fiscal Year Config'),
          ]),

          // ── Admin only ─────────────────────────────────────────────────────
          isAdmin && S.divider(),
          isAdmin && S.listItem()
            .title('🔐 Studio Access Control')
            .id('studio-access-config')
            .child(
              S.document()
                .schemaType('studioAccess')
                .documentId('studio-access-config')
                .title('Studio Access Control')
            ),

        ].filter(Boolean)

        return S.list().title('Content').items(items as any)
      },
    }),

    dashboardPlugin(),
    howToPlugin(),
    visionTool(),
  ],

  schema: {
    types: schemaTypes,

    // ── Initial value templates ─────────────────────────────────────────────
    // Sanity reads templates HERE (schema.templates), not at the workspace
    // top level — up there they were silently ignored (tsc flagged it as an
    // unknown option). It went unnoticed until the Commission Plans list
    // referenced 'ratecard-commission' via S.initialValueTemplateItem, which
    // then failed the whole Structure with "template id is required".
    templates: (prev: any[]) => [
      ...prev,
      // one "new Legal Form" template per form type — the type's list pre-fills it
      ...LEGAL_FORM_TYPES.map(t => ({
        id: `legalForm-${t.value}`, title: t.short, schemaType: 'legalForm',
        value: () => ({ formType: t.value, status: 'draft', version: 1 }),
      })),
      {
        id:         'ratecard-commission',
        title:      'แผนค่าคอมร้านค้า',
        schemaType: 'ratecard',
        value: () => ({
          kind: 'commission', basis: 'monthly', feeExcluded: true, vatIncluded: true, isDefault: false,
          commissionTiers: [{ _type: 'commissionTier', _key: 'base', from: 0, pct: 0 }],
        }),
      },
      // Used by the Playlist list-item in the structure above so that clicking
      // "+" pre-fills the project reference on the new playlist item.
      {
        id:         'playlistItem-by-project',
        title:      'Playlist Item',
        schemaType: 'playlistItem',
        parameters: [{ name: 'projectId', type: 'string', title: 'Project ID' }],
        value: ({ projectId }: { projectId: string }) => ({
          project: { _type: 'reference', _ref: projectId },
          order:   1,
          enabled: true,
        }),
      },
    ],
  },

  // ── Document actions ──────────────────────────────────────────────────────
  document: {
    actions: (prev, ctx) => {
      if (ctx.schemaType === 'project') {
        // Replace the first action (always Publish) with our version that
        // auto-creates a playlist item on first publish.
        // Replace the default delete with ProtectedProjectDeleteAction so
        // active/deployed projects cannot be accidentally deleted.
        // Keep initPlaylistAction as a manual fallback button.
        const [_defaultPublish, ...rest] = prev
        const withProtectedDelete = rest.map(a =>
          (a as any).action === 'delete' ? ProtectedProjectDeleteAction : a
        )
        return [
          ProjectPublishAction,
          ...withProtectedDelete,
          initPlaylistAction,
          SuspendProjectAction,
          ReactivateProjectAction,
          TerminateProjectAction,
        ]
      }
      if (ctx.schemaType === 'media') {
        // Replace default Publish with MediaPublishAction (handles addToPlaylistOnPublish).
        // Keep AddToPlaylistAction as a manual fallback in the ••• menu.
        // AI poster reading lives in the inline button on the Poster Image field
        // (PosterImageAIInput) — no document-action entry needed.
        const [_defaultPublish, ...rest] = prev
        return [MediaPublishAction, ...rest, AddToPlaylistAction]
      }
      if (ctx.schemaType === 'categoryConfig' || ctx.schemaType === 'ratecard' || ctx.schemaType === 'aquamxContact' || ctx.schemaType === 'lineKeywords') {
        // Singleton — block delete and duplicate so it can't be destroyed or duplicated.
        return prev.filter(a => !['delete', 'duplicate'].includes((a as any).action))
      }
      if (ctx.schemaType === 'contract') {
        return [...prev, CreatePartyFromContractAction]
      }
      if (ctx.schemaType === 'adContract') {
        return [...prev, NewRevisionAction, LoadTemplateAction]
      }
      if (ctx.schemaType === 'quotation') {
        return [...prev, NewRevisionAction]
      }
      if (ctx.schemaType === 'projectSite') {
        return [...prev, AILookupAction]
      }
      if (ctx.schemaType === 'party') {
        return [...prev, AIPartyLookupAction, ImportFromContractAction]
      }
      return prev
    },
  },
},
{
  // ── AquaMx Internal — dataset private สำหรับ contact co-broke (PDPA) ──
  // เข้าจาก workspace switcher มุมซ้ายบน หรือ /internal
  name: 'aquamx-internal',
  title: 'AquaMx Internal (co-broke)',
  basePath: '/internal',

  projectId: PROJECT_ID,
  dataset:   'internal',

  plugins: [structureTool(), visionTool()],
  tools: (prev) => [{ name: 'listing-split', title: 'แยก/ล็อกห้อง', component: ListingSplitTool }, ...prev],
  schema: { types: [unitSource, listing] },
}])
