import {CampaignAudienceType, TemplateType, TrackingMode, WorkflowStepType, WorkflowTriggerType} from '@merlin/db';
import type {FilterCondition, FilterGroup, LandingAiFieldCatalog, LandingAiOutlineNode} from '@merlin/types';
import {z} from 'zod';

import {LANDING_PAGE_SLUG_REGEX, isLandingPageUuidShape} from '../slug.js';

const literalSchema = z.union([z.string(), z.number(), z.boolean(), z.null(), z.date()]);
type Literal = z.infer<typeof literalSchema>;
type Json = Literal | {[key: string]: Json} | Json[];
const jsonSchema: z.ZodType<Json> = z.lazy(() => z.union([literalSchema, z.array(jsonSchema), z.record(jsonSchema)]));

const uuid = z.string().uuid();
const email = z.string().email();

export const UtilitySchemas = {
  id: z.object({
    id: uuid,
  }),
  email: z.object({
    email,
  }),
  pagination: z.object({
    page: z
      .union([z.number(), z.string()])
      .transform(value => parseInt(value as string, 10))
      .nullish()
      .transform(value => value ?? 1),
    limit: z
      .union([z.number(), z.string()])
      .transform(value => parseInt(value as string, 10))
      .nullish()
      .transform(value => value ?? 20),
    sort: z.enum(['alphabetical', 'latest']).default('latest'),
  }),
  query: z.object({
    query: z.string().min(3),
    filters: z
      .union([z.array(z.string()), z.string()])
      .transform(value => (Array.isArray(value) ? value : value.split('_').filter(Boolean)))
      .optional()
      .default([]),
  }),
} as const;

export const AuthenticationSchemas = {
  login: z.object({
    email,
    password: z.string().min(6),
  }),
  signup: z.object({
    email,
    password: z.string().min(6),
  }),
  verifyEmail: z.object({
    token: z.string().length(64, 'Invalid verification token'),
  }),
  requestVerification: z.object({
    email,
  }),
  requestPasswordReset: z.object({
    email,
  }),
  resetPassword: z.object({
    token: z.string().length(64, 'Invalid reset token'),
    newPassword: z.string().min(6, 'Password must be at least 6 characters'),
  }),
} as const;

export const AllowlistSchemas = {
  add: z.object({
    email,
    projectIds: z.array(z.string().uuid()).max(50).optional(),
    role: z.literal('MEMBER').default('MEMBER'),
  }),
} as const;

// Zero-width / bidi / formatting characters that render invisibly and aren't normalized away by NFKC.
const invisibleCharRegex =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0]/u;

const projectName = z
  .string()
  .min(1)
  .max(100)
  .refine(val => !invisibleCharRegex.test(val), {
    message: 'Name contains invisible or formatting characters',
  })
  .refine(val => val.normalize('NFC') === val.normalize('NFKC'), {
    message: 'Name contains decorative or look-alike characters. Use plain letters and numbers.',
  });

export const ProjectSchemas = {
  create: z.object({
    name: projectName,
  }),
  update: z.object({
    name: projectName.optional(),
    tracking: z.nativeEnum(TrackingMode).optional(),
    language: z
      .string()
      .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
      .optional(),
  }),
} as const;

export const ContactSchemas = {
  create: z.object({
    email,
    subscribed: z.boolean().default(true),
    data: jsonSchema.optional(),
    doubleOptIn: z.boolean().optional(),
    confirmationTemplateId: uuid.optional(),
  }),
  bulkAction: z.discriminatedUnion('mode', [
    z.object({
      mode: z.literal('ids'),
      contactIds: z.array(uuid).min(1).max(1000),
    }),
    z.object({
      mode: z.literal('query'),
      filter: z
        .object({
          search: z.string().max(255).optional(),
          subscribed: z.boolean().optional(),
        })
        .default({}),
      excludeIds: z.array(uuid).max(10000).optional(),
    }),
  ]),
  lookup: z.object({
    emails: z.array(z.string().email()).min(1).max(500),
  }),
} as const;

const segmentFilterSchema = z.object({
  field: z.string().min(1),
  operator: z.enum([
    'equals',
    'notEquals',
    'contains',
    'notContains',
    'greaterThan',
    'lessThan',
    'greaterThanOrEqual',
    'lessThanOrEqual',
    'exists',
    'notExists',
    'within',
    'olderThan',
    'triggered',
    'triggeredWithin',
    'triggeredOlderThan',
    'notTriggered',
    'notTriggeredWithin',
    'memberOfSegment',
    'notMemberOfSegment',
  ]),
  value: z.any().optional(),
  unit: z.enum(['days', 'hours', 'minutes']).optional(),
});

const filterGroupSchema: z.ZodType<FilterGroup> = z.lazy(() =>
  z.object({
    filters: z.array(segmentFilterSchema),
    conditions: filterConditionSchema.optional(),
  }),
);

const filterConditionSchema: z.ZodType<FilterCondition> = z.lazy(() =>
  z.object({
    logic: z.enum(['AND', 'OR']),
    groups: z.array(filterGroupSchema).min(1),
  }),
);

export const SegmentSchemas = {
  filter: segmentFilterSchema,
  filterGroup: filterGroupSchema,
  filterCondition: filterConditionSchema,
  create: z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    type: z.enum(['DYNAMIC', 'STATIC']).default('DYNAMIC'),
    condition: filterConditionSchema.optional(),
    trackMembership: z.boolean().default(false),
  }),
  update: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    type: z.enum(['DYNAMIC', 'STATIC']).optional(),
    condition: filterConditionSchema.optional(),
    trackMembership: z.boolean().optional(),
  }),
  members: z.object({
    emails: z.array(z.string().email()).min(1).max(500),
    createMissing: z.boolean().optional(),
    subscribed: z.boolean().optional(),
  }),
};

export const TemplateSchemas = {
  create: z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    subject: z.string().min(1),
    body: z.string().min(1),
    from: email,
    fromName: z.string().max(100).nullish(),
    replyTo: email.nullish(),
    type: z.nativeEnum(TemplateType).default('MARKETING'),
  }),
  update: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    subject: z.string().min(1).optional(),
    body: z.string().min(1).optional(),
    from: email.optional(),
    fromName: z.string().max(100).nullish(),
    replyTo: email.nullish(),
    type: z.nativeEnum(TemplateType).optional(),
  }),
  // Bulk operation payload for POST /templates/bulk-update.
  //
  // Currently the only supported operation is `delete: true` (bulk delete).
  // The schema is intentionally kept open-ended so future tag-related fields
  // (e.g. `addTags?: string[]`, `removeTags?: string[]`) can stack onto the
  // same endpoint once a `Template.tags` column exists — without changing the
  // request shape callers already depend on. Keep this as the single source of
  // truth for what bulk operations the endpoint accepts.
  bulkUpdate: z.object({
    ids: z.array(uuid).min(1).max(1000),
    delete: z.boolean().optional(),
  }),
};

export const WorkflowSchemas = {
  create: z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    eventName: z.string().min(1),
    allowReentry: z.boolean().optional(),
    enabled: z.boolean().default(false),
  }),
  update: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    triggerType: z.nativeEnum(WorkflowTriggerType).optional(),
    triggerConfig: jsonSchema.optional(),
    enabled: z.boolean().optional(),
    allowReentry: z.boolean().optional(),
  }),
  addStep: z.object({
    type: z.nativeEnum(WorkflowStepType),
    name: z.string().min(1).max(100),
    position: jsonSchema,
    config: jsonSchema,
    templateId: uuid.optional(),
    autoConnect: z.boolean().optional(),
  }),
  updateStep: z.object({
    name: z.string().min(1).max(100).optional(),
    position: jsonSchema.optional(),
    config: jsonSchema.optional(),
    templateId: uuid.optional().nullable(),
  }),
  createTransition: z.object({
    fromStepId: uuid,
    toStepId: uuid,
    condition: jsonSchema.optional(),
    priority: z.number().int().min(0).default(0),
  }),
  startExecution: z.object({
    contactId: uuid,
    context: jsonSchema.optional(),
  }),
  // Bulk operation payload for POST /workflows/bulk-update.
  //
  // Currently the only supported operation is `delete: true` (bulk delete).
  // Mirrors `TemplateSchemas.bulkUpdate` and is intentionally kept open-ended so
  // future bulk operations (e.g. enable/disable) can stack onto the same
  // endpoint without changing the request shape callers already depend on.
  bulkUpdate: z.object({
    ids: z.array(uuid).min(1).max(1000),
    delete: z.boolean().optional(),
  }),
};

export const WorkflowStepConfigSchemas = {
  sendEmail: z.object({
    templateId: uuid,
    recipient: z
      .object({
        type: z.enum(['CONTACT', 'CUSTOM']),
        customEmail: email.optional(),
      })
      .refine(
        data => {
          // If type is CUSTOM, customEmail must be provided
          if (data.type === 'CUSTOM') {
            return !!data.customEmail;
          }
          return true;
        },
        {
          message: 'Custom email is required when recipient type is CUSTOM',
        },
      )
      .optional(),
  }),
  delay: z
    .object({
      amount: z.number().positive(),
      unit: z.enum(['minutes', 'hours', 'days']),
    })
    .refine(
      data => {
        // Max 365 days
        const maxMinutes = 365 * 24 * 60;
        const maxHours = 365 * 24;
        const maxDays = 365;

        if (data.unit === 'minutes') return data.amount <= maxMinutes;
        if (data.unit === 'hours') return data.amount <= maxHours;
        if (data.unit === 'days') return data.amount <= maxDays;
        return true;
      },
      {
        message: 'Delay cannot exceed 365 days',
      },
    ),
  waitForEvent: z.object({
    eventName: z.string().min(1),
    timeout: z.number().positive().max(31536000, 'Timeout cannot exceed 365 days (31,536,000 seconds)').optional(),
  }),
  condition: z.union([
    // Legacy binary condition (if/else)
    z.object({
      field: z.string().min(1),
      operator: z.enum([
        'equals',
        'notEquals',
        'contains',
        'notContains',
        'greaterThan',
        'lessThan',
        'greaterThanOrEqual',
        'lessThanOrEqual',
        'exists',
        'notExists',
      ]),
      value: z.any().optional(),
    }),
    // Multi-branch condition (switch/case)
    z.object({
      mode: z.literal('multi'),
      field: z.string().min(1),
      branches: z
        .array(
          z.object({
            id: z.string().min(1),
            name: z.string().min(1),
            operator: z.enum([
              'equals',
              'notEquals',
              'contains',
              'notContains',
              'greaterThan',
              'lessThan',
              'greaterThanOrEqual',
              'lessThanOrEqual',
              'exists',
              'notExists',
            ]),
            value: z.any().optional(),
          }),
        )
        .min(1)
        .max(20),
    }),
  ]),
  webhook: z.object({
    url: z.string().url(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('POST'),
    headers: z.record(z.string()).optional(),
    body: jsonSchema.optional(),
  }),
  updateContact: z
    .object({
      updates: z.record(z.any()).optional(),
      subscriptionAction: z.enum(['none', 'subscribe', 'unsubscribe']).optional(),
    })
    .refine(
      value =>
        (value.updates && Object.keys(value.updates).length > 0) ||
        (value.subscriptionAction && value.subscriptionAction !== 'none'),
      {message: 'Provide at least one field to update or a subscription action'},
    ),
};

export const DomainSchemas = {
  create: z.object({
    projectId: uuid,
    domain: z
      .string()
      .min(3)
      .max(253)
      .refine(
        value => {
          // Basic domain validation regex
          const domainRegex = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/i;
          return domainRegex.test(value);
        },
        {
          message: 'Invalid domain format',
        },
      ),
  }),
  projectId: z.object({
    projectId: uuid,
  }),
};

export const CampaignSchemas = {
  create: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    subject: z.string().min(1),
    body: z.string().min(1),
    from: email,
    fromName: z.string().max(100).nullish(),
    replyTo: email.nullish(),
    type: z.nativeEnum(TemplateType).default(TemplateType.MARKETING),
    audienceType: z.nativeEnum(CampaignAudienceType),
    audienceCondition: filterConditionSchema.optional(),
    segmentId: uuid.optional(),
  }),
  schedule: z.object({
    scheduledFor: z.string(),
  }),
  update: z.object({
    name: z.string().optional(),
    description: z.string().optional(),
    subject: z.string().optional(),
    body: z.string().optional(),
    from: z.string().optional(),
    fromName: z.string().max(100).nullish(),
    replyTo: z.string().nullish(),
    type: z.nativeEnum(TemplateType).optional(),
    audienceType: z.nativeEnum(CampaignAudienceType).optional(),
    audienceCondition: filterConditionSchema.optional(),
    segmentId: z.string().optional(),
  }),
  sendTest: z.object({
    email,
  }),
  // Bulk operation payload for POST /campaigns/bulk-update.
  //
  // Currently the only supported operation is `delete: true` (bulk delete).
  // Mirrors `TemplateSchemas.bulkUpdate` and is intentionally kept open-ended so
  // future bulk operations can stack onto the same endpoint without changing the
  // request shape callers already depend on.
  bulkUpdate: z.object({
    ids: z.array(uuid).min(1).max(1000),
    delete: z.boolean().optional(),
  }),
} as const;

export const ActionSchemas = {
  track: z.object({
    event: z.string().min(1),
    email,
    subscribed: z.boolean().optional(),
    data: jsonSchema.optional(),
  }),
  send: z
    .object({
      to: z.union([
        email, // Simple email string (backward compatible)
        z.object({
          // Object with name and email
          name: z.string().optional(),
          email: email,
        }),
        z.array(
          z.union([
            email, // Array of email strings
            z.object({
              // Array of objects with name and email
              name: z.string().optional(),
              email: email,
            }),
          ]),
        ),
      ]),
      subject: z
        .string()
        .min(1)
        .max(998)
        .regex(/^[^\r\n]*$/, 'Subject contains invalid characters')
        .optional(),
      body: z.string().min(1).optional(),
      template: uuid.optional(),
      subscribed: z.boolean().optional(),
      name: z.string().optional(),
      from: z
        .union(
          [
            email, // Simple email string (backward compatible)
            z.object({
              // Object with name and email
              name: z
                .string()
                .regex(/^[^\r\n]*$/, 'Name contains invalid characters')
                .optional(),
              email: email,
            }),
          ],
          {
            errorMap: (issue, ctx) => {
              if (issue.code === z.ZodIssueCode.invalid_union) {
                return {
                  message:
                    'Invalid "from" field. Expected a valid email string (e.g., "hello@example.com") or an object with an email field and optional name (e.g., {email: "hello@example.com", name: "My App"})',
                };
              }
              return {message: ctx.defaultError};
            },
          },
        )
        .optional(),
      reply: email.optional(),
      headers: z
        .record(
          z.string().regex(/^[^\r\n]+$/, 'Header key contains invalid characters'),
          z
            .string()
            .max(998)
            .regex(/^[^\r\n]*$/, 'Header value contains invalid characters'),
        )
        .optional(),
      data: jsonSchema.optional(),
      attachments: z
        .array(
          z
            .object({
              filename: z
                .string()
                .min(1)
                .max(255)
                .regex(/^[^\r\n"]+$/, 'Filename contains invalid characters'),
              content: z.string().min(1), // Base64 encoded file content
              contentType: z.string().min(1).max(255),
              contentId: z
                .string()
                .min(1)
                .max(255)
                .regex(/^[^<>\r\n]+$/, 'Content ID cannot contain <, >, \\r, or \\n')
                .optional(),
              disposition: z.enum(['attachment', 'inline']).default('attachment'),
            })
            .refine(data => data.disposition !== 'inline' || !!data.contentId, {
              message: 'Content ID is required when disposition is inline',
              path: ['contentId'],
            }),
        )
        .max(Number(process.env['MAX_ATTACHMENTS_COUNT'] ?? 10))
        .optional(),
    })
    .superRefine((data, ctx) => {
      // Validate that either template or subject+body are provided
      if (!data.template && !(data.subject && data.body)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Either template ID or both subject and body are required',
          path: ['template'],
        });
      }

      // Validate total attachment size
      if (data.attachments && data.attachments.length > 0) {
        const maxSizeMb = Number(process.env['MAX_ATTACHMENT_SIZE_MB'] ?? 10);
        const maxBase64Length = Math.floor((maxSizeMb * 1024 * 1024 * 4) / 3);
        const totalBase64Length = data.attachments.reduce((sum, att) => sum + att.content.length, 0);
        if (totalBase64Length > maxBase64Length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Total attachment size must not exceed ${maxSizeMb}MB`,
            path: ['attachments'],
          });
        }
      }
    }),
  verify: z.object({
    email,
  }),
} as const;

export const BillingLimitSchemas = {
  update: z.object({
    workflows: z.coerce.number().int().positive().nullable(),
    campaigns: z.coerce.number().int().positive().nullable(),
    transactional: z.coerce.number().int().positive().nullable(),
    inbound: z.coerce.number().int().positive().nullable(),
  }),
} as const;

export const MembershipSchemas = {
  addMember: z.object({
    email,
    role: z.enum(['ADMIN', 'MEMBER']).default('MEMBER'),
  }),
  updateRole: z.object({
    role: z.enum(['ADMIN', 'MEMBER']),
  }),
} as const;

const formFieldKey = z
  .string()
  .min(1)
  .max(50)
  .regex(
    /^[a-zA-Z][a-zA-Z0-9_]*$/,
    'Field key must start with a letter and contain only letters, numbers, and underscores',
  );

const formSlug = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens');

export const landingPageSlug = z
  .string()
  .min(1)
  .max(50)
  .regex(LANDING_PAGE_SLUG_REGEX, 'Slug must be lowercase alphanumeric with hyphens')
  .refine(value => !isLandingPageUuidShape(value), {
    message: 'Slug cannot be a UUID',
  });

const formFieldSchema = z
  .object({
    key: formFieldKey,
    label: z.string().min(1).max(100),
    type: z.enum(['text', 'email', 'textarea', 'number', 'tel', 'url', 'date', 'select', 'checkbox']),
    required: z.boolean().default(false),
    placeholder: z.string().max(200).optional(),
    options: z.array(z.string().min(1).max(100)).max(42).optional(),
  })
  .superRefine((field, ctx) => {
    if (field.type === 'select' && (!field.options || field.options.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select fields must have at least one option',
        path: ['options'],
      });
    }
  });

const hexColor = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a hex color');

const formSettingsSchema = z.object({
  title: z.string().max(200).optional(),
  description: z.string().max(1000).optional(),
  successMessage: z.string().max(500).optional(),
  redirectUrl: z.string().url().max(2000).optional(),
  emailPlaceholder: z.string().max(200).optional(),
  fieldOrder: z.array(z.string().min(1).max(50)).max(21).optional(),
  doubleOptIn: z.boolean().default(false),
  defaultSubscribed: z.boolean().optional(),
  confirmationTemplateId: uuid.optional(),
  tags: z.record(z.union([z.string(), z.boolean(), z.number()])).optional(),
  eventName: z.string().min(1).max(100).optional(),
  verifyEmail: z.boolean().default(false),
  buttonLabel: z.string().max(50).optional(),
  buttonTextColor: hexColor.optional(),
  buttonColor: hexColor.optional(),
  formBackgroundColor: hexColor.optional(),
  titleColor: hexColor.optional(),
  descriptionColor: hexColor.optional(),
  labelColor: hexColor.optional(),
  inputBackgroundColor: hexColor.optional(),
  inputBorderColor: hexColor.optional(),
  inputTextColor: hexColor.optional(),
  inputPlaceholderColor: hexColor.optional(),
  successColor: hexColor.optional(),
  errorColor: hexColor.optional(),
  themeId: z.enum(['default', 'dark', 'slate', 'ocean']).optional(),
});

const landingPageSettingsSchema = z.object({
  title: z.string().max(200).optional(),
  description: z.string().max(1000).optional(),
  faviconUrl: z.string().url().max(2000).optional(),
  canonicalUrl: z.string().url().max(2000).optional(),
  ogTitle: z.string().max(200).optional(),
  ogDescription: z.string().max(1000).optional(),
  ogImageUrl: z.string().url().max(2000).optional(),
  twitterCard: z.enum(['summary', 'summary_large_image']).optional(),
  gtmId: z
    .string()
    .regex(/^GTM-[A-Z0-9]+$/i, 'Invalid GTM container ID')
    .max(20)
    .optional(),
  ga4Id: z
    .string()
    .regex(/^G-[A-Z0-9]+$/i, 'Invalid GA4 measurement ID')
    .max(20)
    .optional(),
  fbPixelId: z.string().regex(/^\d+$/, 'Invalid Facebook Pixel ID').max(20).optional(),
});

const puckDataSchema = z
  .object({
    root: z.object({props: z.record(z.unknown()).default({})}).default({props: {}}),
    content: z.array(z.record(z.unknown())).default([]),
  })
  .passthrough();

const landingPageKindSchema = z.enum(['PUCK', 'HTML']);

export const LandingPageSchemas = {
  settings: landingPageSettingsSchema,
  create: z.object({
    name: z.string().min(1).max(100),
    slug: landingPageSlug,
    data: puckDataSchema.default({root: {props: {}}, content: []}),
    settings: landingPageSettingsSchema.default({}),
    published: z.boolean().default(false),
    kind: landingPageKindSchema.default('PUCK'),
  }),
  update: z.object({
    name: z.string().min(1).max(100).optional(),
    slug: landingPageSlug.optional(),
    data: puckDataSchema.optional(),
    settings: landingPageSettingsSchema.optional(),
    published: z.boolean().optional(),
    kind: z.never().optional(),
  }),
  replaceHtml: z.object({
    data: puckDataSchema,
    settings: landingPageSettingsSchema.optional(),
  }),
} as const;

const landingAiFieldCatalogSchema: z.ZodType<LandingAiFieldCatalog> = z.lazy(() =>
  z.object({
    type: z.string().min(1).max(40),
    label: z.string().max(120).optional(),
    hint: z.string().max(40).optional(),
    options: z
      .array(
        z.object({
          label: z.string(),
          value: z.unknown(),
        }),
      )
      .max(80)
      .optional(),
    allow: z.array(z.string().min(1).max(80)).max(80).optional(),
    objectFields: z.record(landingAiFieldCatalogSchema).optional(),
    arrayFields: z.record(landingAiFieldCatalogSchema).optional(),
  }),
);

const landingAiComponentCatalogSchema = z.object({
  type: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  category: z.string().max(80).optional(),
  description: z.string().max(400).optional(),
  useWhen: z.string().max(400).optional(),
  fields: z.record(landingAiFieldCatalogSchema).default({}),
  slots: z.array(z.string().min(1).max(80)).max(20).default([]),
  defaultProps: z.record(z.unknown()).optional(),
});

const landingAiPickedElementSchema = z.object({
  id: z.string().min(1).max(80),
  blockId: z.string().max(200).nullable(),
  blockType: z.string().max(80).nullable(),
  selector: z.string().max(500),
  tag: z.string().min(1).max(40),
  classes: z.array(z.string().max(120)).max(20).default([]),
  text: z.string().max(120).default(''),
  outerHtml: z.string().max(1_500).default(''),
  rect: z.object({
    width: z.number(),
    height: z.number(),
  }),
  styles: z.record(z.string().max(240)).refine(value => Object.keys(value).length <= 30),
  propMatches: z.array(z.string().max(160)).max(20).default([]),
});

const landingAiOutlineNodeSchema: z.ZodType<LandingAiOutlineNode> = z.lazy(() =>
  z.object({
    id: z.string().max(200),
    type: z.string().min(1).max(80),
    props: z.record(z.unknown()),
    slots: z.record(z.array(landingAiOutlineNodeSchema)).optional(),
  }),
);

const LANDING_AI_TEXT_MAX = 8_000;
const LANDING_AI_REASONING_MAX = 16_000;
const LANDING_AI_TOOL_INPUT_MAX = 100_000;
const LANDING_AI_TOOL_OUTPUT_MAX = 100_000;
const LANDING_AI_METADATA_MAX = 20_000;
const LANDING_AI_PROVIDER_METADATA_MAX = 4_000;

function jsonChars(value: unknown): number {
  try {
    const serialized = JSON.stringify(value);
    return serialized ? serialized.length : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function compactProviderMetadata(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  const compacted: Record<string, unknown> = {};
  for (const [provider, options] of Object.entries(value)) {
    if (
      options !== null &&
      typeof options === 'object' &&
      !Array.isArray(options) &&
      'reasoningEncryptedContent' in options
    ) {
      const rest = {...options};
      delete rest.reasoningEncryptedContent;
      compacted[provider] = rest;
    } else {
      compacted[provider] = options;
    }
  }
  return compacted;
}

export const LANDING_AI_TOOL_NAMES = [
  'get_block',
  'get_component_schema',
  'get_page',
  'list_forms',
  'update_block',
  'update_block_prop',
  'insert_block',
  'move_block',
  'remove_block',
  'duplicate_block',
  'set_block_css',
  'set_element_style',
  'set_page_style',
  'update_page',
  'replace_page',
] as const;

function isLandingAiToolPart(type: string): boolean {
  if (!type.startsWith('tool-')) {
    return false;
  }
  return (LANDING_AI_TOOL_NAMES as readonly string[]).includes(type.slice('tool-'.length));
}

const landingAiTextPartSchema = z
  .object({
    type: z.literal('text'),
    text: z.string().max(LANDING_AI_TEXT_MAX),
    state: z.enum(['streaming', 'done']).optional(),
    providerMetadata: z.unknown().optional(),
  })
  .superRefine((part, ctx) => {
    if (part.providerMetadata !== undefined && jsonChars(part.providerMetadata) > LANDING_AI_PROVIDER_METADATA_MAX) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Text metadata is too large'});
    }
  });

const landingAiReasoningPartSchema = z
  .object({
    type: z.literal('reasoning'),
    id: z.string().max(200).optional(),
    text: z.string().max(LANDING_AI_REASONING_MAX),
    state: z.enum(['streaming', 'done']).optional(),
    providerMetadata: z.unknown().optional().transform(compactProviderMetadata),
  })
  .superRefine((part, ctx) => {
    if (part.providerMetadata !== undefined && jsonChars(part.providerMetadata) > LANDING_AI_PROVIDER_METADATA_MAX) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Reasoning metadata is too large'});
    }
  });

const landingAiStepStartPartSchema = z.object({
  type: z.literal('step-start'),
});

const landingAiToolPartSchema = z
  .object({
    type: z.string().refine(isLandingAiToolPart, 'Unknown tool part'),
    toolCallId: z.string().min(1).max(200),
    state: z.enum(['input-streaming', 'input-available', 'output-available', 'output-error']),
    input: z.unknown().optional(),
    output: z.unknown().optional(),
    errorText: z.string().max(4_000).optional(),
    rawInput: z.string().max(LANDING_AI_TEXT_MAX).optional(),
    providerExecuted: z.boolean().optional(),
    preliminary: z.boolean().optional(),
    callProviderMetadata: z.unknown().optional(),
  })
  .superRefine((part, ctx) => {
    if (part.input !== undefined && jsonChars(part.input) > LANDING_AI_TOOL_INPUT_MAX) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Tool input is too large'});
    }
    if (part.output !== undefined && jsonChars(part.output) > LANDING_AI_TOOL_OUTPUT_MAX) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Tool output is too large'});
    }
    if (
      part.callProviderMetadata !== undefined &&
      jsonChars(part.callProviderMetadata) > LANDING_AI_PROVIDER_METADATA_MAX
    ) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Tool metadata is too large'});
    }
  });

const landingAiMessagePartSchema = z.union([
  landingAiTextPartSchema,
  landingAiReasoningPartSchema,
  landingAiStepStartPartSchema,
  landingAiToolPartSchema,
]);

const landingAiMessageSchema = z.object({
  id: z.string().max(200).optional(),
  role: z.enum(['user', 'assistant']),
  metadata: z
    .unknown()
    .optional()
    .refine(value => value === undefined || jsonChars(value) <= LANDING_AI_METADATA_MAX, 'Metadata is too large'),
  parts: z.array(landingAiMessagePartSchema).min(1).max(40),
});

export const LandingPageAiSchemas = {
  formFeedback: z.object({
    formHtml: z.string().max(20_000),
    css: z.string().max(20_000).default(''),
    successMessage: z.string().max(500).default(''),
  }),
  chat: z.object({
    id: z.string().max(200).optional(),
    messages: z.array(landingAiMessageSchema).min(1).max(60),
    catalog: z.array(landingAiComponentCatalogSchema).max(80),
    outline: z.object({
      root: z.record(z.unknown()).default({}),
      content: z.array(landingAiOutlineNodeSchema).max(200),
      truncated: z.boolean().optional(),
      omittedBlocks: z.number().int().min(0).optional(),
    }),
    selectedId: z.string().max(200).nullish(),
    pickedElements: z.array(landingAiPickedElementSchema).max(10).optional(),
  }),
  tools: {
    getBlock: z.object({
      id: z.string().min(1).max(200),
    }),
    getComponentSchema: z.object({
      type: z.string().min(1).max(80),
    }),
    getPage: z.object({}),
    listForms: z.object({}),
    updateBlock: z.object({
      id: z.string().min(1).max(200),
      props: z.record(z.unknown()),
    }),
    updateBlockProp: z.object({
      id: z.string().min(1).max(200),
      path: z.string().min(1).max(200),
      value: z.unknown(),
    }),
    insertBlock: z.object({
      type: z.string().min(1).max(80),
      props: z.record(z.unknown()).optional(),
      parentId: z.string().min(1).max(200).optional(),
      slot: z.string().min(1).max(80).optional(),
      index: z.number().int().min(0).optional(),
    }),
    moveBlock: z.object({
      id: z.string().min(1).max(200),
      parentId: z.string().min(1).max(200).optional(),
      slot: z.string().min(1).max(80).optional(),
      index: z.number().int().min(0).optional(),
    }),
    removeBlock: z.object({
      id: z.string().min(1).max(200),
    }),
    duplicateBlock: z.object({
      id: z.string().min(1).max(200),
    }),
    setBlockCss: z.object({
      id: z.string().min(1).max(200),
      css: z.string().max(20_000),
    }),
    setElementStyle: z.object({
      blockId: z.string().min(1).max(200),
      selector: z.string().min(1).max(500),
      declarations: z.record(z.string().max(240)).refine(value => Object.keys(value).length <= 40),
    }),
    setPageStyle: z.object({
      selector: z.string().min(1).max(500),
      declarations: z.record(z.string().max(240)).refine(value => Object.keys(value).length <= 40),
    }),
    updatePage: z.object({
      rootProps: z.record(z.unknown()),
    }),
    replacePage: z.object({
      content: z.array(z.record(z.unknown())).max(80),
    }),
  },
} as const;

export const FormSchemas = {
  field: formFieldSchema,
  settings: formSettingsSchema,
  create: z.object({
    name: z.string().min(1).max(100),
    slug: formSlug,
    fields: z.array(formFieldSchema).max(20).default([]),
    settings: formSettingsSchema.default({}),
    segmentId: uuid.optional(),
    enabled: z.boolean().default(true),
    createSegment: z.boolean().optional(),
  }),
  update: z.object({
    name: z.string().min(1).max(100).optional(),
    slug: formSlug.optional(),
    fields: z.array(formFieldSchema).max(20).optional(),
    settings: formSettingsSchema.optional(),
    segmentId: uuid.nullable().optional(),
    enabled: z.boolean().optional(),
    createSegment: z.boolean().optional(),
  }),
  submit: z.object({
    email,
    data: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
    hp: z.string().max(0).optional(),
  }),
} as const;
