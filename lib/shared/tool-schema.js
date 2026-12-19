/**
 * Model-facing JSON Schema for the `visual_annotator_read` tool.
 *
 * Kept here (rather than inline) so a unit test can guard it: DSH's tool
 * registry only accepts a strict JSON Schema subset where `type` must be a
 * single string and unions must be spelled with `oneOf`. A `type` array makes
 * `tools.register()` throw `JsonSchemaError`, and the plugin used to swallow
 * that error — the tool then existed in the docs but never in an agent's
 * toolset. Do not reintroduce type arrays.
 */

/** Union of one JSON type and `null`, the subset-safe way to express "may be null". */
const nullable = (type) => ({ oneOf: [{ type }, { type: 'null' }] });

export const TOOL_PARAMETERS = {
	type: 'object',
	additionalProperties: false,
	properties: {
		ids: {
			type: 'array',
			items: { type: 'string' },
			description: '只返回这些 id 的标注（如 ["p1","p3"]）；配合用户消息里的「[标注 #pN]」引用标记使用。缺省返回全部。',
		},
		shots: {
			oneOf: [{ type: 'string' }, { type: 'integer' }],
			description: "内联截图控制：'none' 不带截图；'all' 全部；正整数 n=最近 n 张；缺省最近 3 张。",
		},
		wait_seconds: {
			type: 'integer',
			description: '等待新标注秒数 0-60（默认 0）：无新 pick 时轮询等待，出现新 pick 或超时返回。',
		},
		roles: {
			oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
			description:
				"按角色过滤：'target' 只要改动对象、'reference' 只要只读参照规范；也可给数组。缺省返回全部（参照在前，目标在后）。",
		},
	},
};

export const TOOL_OUTPUT_SCHEMA = {
	type: 'object',
	required: ['ok'],
	additionalProperties: false,
	properties: {
		ok: { type: 'boolean' },
		count: { type: 'integer' },
		rev: { type: 'string' },
		markdown: { type: 'string' },
		picks: {
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				properties: {
					id: { type: 'string' },
					selector: { type: 'string' },
					tag: { type: 'string' },
					text: { type: 'string' },
					// 文案改写（0.9.0）：与 lib/index.js 返回的 pick 字段一一对应，
					// additionalProperties: false 下漏声明会被 DSH 整次拒绝（issue #38）。
					textLength: { type: 'number', description: '原文完整字数（text 可能被截断）' },
					textTruncated: { type: 'boolean', description: 'text 是否被截断，true 表示原文还有下半段' },
					textEdit: { type: 'boolean', description: '是否只改文字（改文案模式）' },
					wantedText: { type: 'string', description: '用户填的期望文案，未填为 ""' },
					comment: { type: 'string' },
					shotPath: nullable('string'),
					url: { type: 'string' },
					pageRect: nullable('object'),
					// 参考模式：role=reference 的是只读规范，role=target 才是改动对象。
					role: { type: 'string', description: "'target' 或 'reference'" },
					roleSource: { type: 'string' },
					pageKey: { type: 'string' },
					pageTitle: { type: 'string' },
					refLabel: { type: 'string', description: "该参照标注所在页的 R 编号，如 'R1'；改动标注为 ''" },
					spec: { type: 'array', items: { type: 'string' } },
					included: { type: 'boolean' },
					referenced: { type: 'boolean' },
					resend: { type: 'boolean' },
					pageClosed: { type: 'boolean' },
					// 配对：目标标注 pairIds 是它参照的全部参考标注（pairId 是第一条）；
					// 参考标注回列引用它的目标。
					pairIds: { type: 'array', items: { type: 'string' } },
					pairId: nullable('string'),
					pairedTargets: { type: 'array', items: { type: 'string' } },
				},
			},
		},
		attachments: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					pickId: { type: 'string' },
					ref: { type: 'object' },
				},
			},
		},
	},
};
