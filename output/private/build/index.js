"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const block_basekit_server_api_1 = require("@lark-opdev/block-basekit-server-api");
const { t } = block_basekit_server_api_1.field;
// 定义 API 地址，默认使用火山引擎北京节点
const API_ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v3/images/generations';
// 添加域名白名单
block_basekit_server_api_1.basekit.addDomainList(['ark.cn-beijing.volces.com']);
block_basekit_server_api_1.basekit.addField({
    // 定义捷径的i18n语言资源
    i18n: {
        messages: {
            'zh-CN': {
                'apiKey': 'API Key',
                'model': '模型 ID',
                'prompt': '提示词',
                'refImages': '参考图字段',
                'segmentMode': '分段模式',
                'separator': '自定义分段符',
                'generating': '生成中...',
                'error': '生成失败',
            },
            'en-US': {
                'apiKey': 'API Key',
                'model': 'Model ID',
                'prompt': 'Prompt',
                'refImages': 'Reference Image Field',
                'segmentMode': 'Segmentation Mode',
                'separator': 'Custom Separator',
                'generating': 'Generating...',
                'error': 'Error',
            },
            'ja-JP': {
                'apiKey': 'API Key',
                'model': 'モデル ID',
                'prompt': 'プロンプト',
                'refImages': '参考画像フィールド',
                'segmentMode': 'セグメンテーションモード',
                'separator': 'カスタム区切り文字',
                'generating': '生成中...',
                'error': 'エラー',
            },
        }
    },
    // 定义捷径的入参
    formItems: [
        {
            key: 'apiKey',
            label: t('apiKey'),
            component: block_basekit_server_api_1.FieldComponent.Input,
            props: {
                placeholder: '请输入火山引擎 API Key',
            },
            validator: {
                required: true,
            }
        },
        {
            key: 'model',
            label: t('model'),
            component: block_basekit_server_api_1.FieldComponent.Input,
            props: {
                placeholder: '例如: ep-20260306143314-mskh4',
            },
            validator: {
                required: true,
            }
        },
        {
            key: 'prompt',
            label: t('prompt'),
            component: block_basekit_server_api_1.FieldComponent.Input,
            props: {
                placeholder: '请输入提示词，或引用文本字段',
            },
            validator: {
                required: true,
            }
        },
        {
            key: 'segmentMode',
            label: t('segmentMode'),
            component: block_basekit_server_api_1.FieldComponent.SingleSelect,
            props: {
                options: [
                    { label: '不分段 (整体生成)', value: 'none' },
                    { label: '智能分段 (按换行/分号/句号)', value: 'auto' },
                    { label: '自定义分段符', value: 'custom' },
                ]
            },
            validator: {
                required: true,
            }
        },
        {
            key: 'separator',
            label: t('separator'),
            component: block_basekit_server_api_1.FieldComponent.Input,
            props: {
                placeholder: '当选择自定义分段符时填写，如 ;',
            }
        },
        {
            key: 'refImages',
            label: t('refImages'),
            component: block_basekit_server_api_1.FieldComponent.FieldSelect,
            props: {
                supportType: [block_basekit_server_api_1.FieldType.Attachment],
            },
        }
    ],
    // 定义捷径的返回结果类型 - 附件
    resultType: {
        type: block_basekit_server_api_1.FieldType.Attachment,
    },
    // 运行时逻辑
    execute: async (formItemParams, context) => {
        const { apiKey, model, prompt, refImages, segmentMode, separator } = formItemParams;
        // 结构化日志工具
        function debugLog(event, payload, isError = false) {
            const logData = {
                trace_id: context.logID || `trace_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                event,
                timestamp: new Date().toISOString(),
                context: {
                    inputs: { model, promptLength: prompt?.length, segmentMode, refImagesCount: refImages?.length },
                    locals: payload
                },
                ai_remedy_hint: isError ? "Check API Key, Model ID validity, or Volcengine quota." : undefined
            };
            console.log(JSON.stringify(logData));
        }
        debugLog('start_execution', { step: 'init' });
        try {
            // 1. 解析参考图
            // refImages 是附件字段的值 (Array)
            // 需要提取 tmp_url
            let imageUrls = [];
            if (Array.isArray(refImages) && refImages.length > 0) {
                imageUrls = refImages.map((img) => img.tmp_url).filter((url) => url);
            }
            debugLog('ref_images_parsed', { count: imageUrls.length, urls: imageUrls });
            // 2. 解析 Prompt 分段
            // 逻辑更新：提取第一段作为“全局基调”，然后拼接到后续每一段
            let finalPromptList = [];
            const rawPrompt = String(prompt || "").trim();
            if (!rawPrompt) {
                throw new Error("Prompt is empty");
            }
            // 关键修复：segmentMode 可能是对象 {label: "...", value: "auto"} 也可能是字符串 "auto"
            let modeValue = 'none';
            if (typeof segmentMode === 'string') {
                modeValue = segmentMode;
            }
            else if (segmentMode && typeof segmentMode === 'object' && segmentMode.value) {
                modeValue = segmentMode.value;
            }
            let segments = [];
            if (modeValue === 'auto') {
                // 智能分段：按换行符分割
                segments = rawPrompt.split(/[\n]+/).map(p => p.trim()).filter(p => p);
            }
            else if (modeValue === 'custom' && separator) {
                segments = rawPrompt.split(separator).map(p => p.trim()).filter(p => p);
            }
            else {
                segments = [rawPrompt];
            }
            // 关键修复：如果 Prompt 第一行是标题（不含 "0." 开头），且第二行才是 "0. 全局基调"，则需要跳过第一行
            // 根据用户日志，Input Prompt 是 "【详情页模块化绘画方案 (支持长图拼合)】\n0. 全局基调设定..."
            // segments[0] = "【详情页模块化绘画方案 (支持长图拼合)】"
            // segments[1] = "0. 全局基调设定..."
            // segments[2] = "1. [首屏引流模块]..."
            // 我们需要找到以 "0." 开头的段落作为 Base Prompt
            let basePrompt = "";
            let startIndex = 0;
            // 查找 Base Prompt 索引
            const baseIndex = segments.findIndex(s => s.trim().startsWith("0."));
            if (baseIndex !== -1) {
                basePrompt = segments[baseIndex];
                // 有效内容从 baseIndex + 1 开始
                startIndex = baseIndex + 1;
            }
            else {
                // 如果没有找到 0. 开头，默认第一段就是普通段落，或者整体不分段逻辑（视具体情况而定）
                // 这里假设如果没有 0.，则第一段就是 Base，或者根本没有 Base
                // 简单起见，如果 modeValue !== 'none' 且 segments > 1，默认 segments[0] 为 Base
                if (segments.length > 1 && modeValue !== 'none') {
                    basePrompt = segments[0];
                    startIndex = 1;
                }
            }
            if (startIndex < segments.length && modeValue !== 'none') {
                for (let i = startIndex; i < segments.length; i++) {
                    if (basePrompt) {
                        finalPromptList.push(`${basePrompt}\n${segments[i]}`);
                    }
                    else {
                        finalPromptList.push(segments[i]);
                    }
                }
            }
            else {
                // 只有一段，或者没有找到后续段落
                if (basePrompt && startIndex === segments.length) {
                    // 只有 Base Prompt，没有后续？这通常不应该发生，或者用户只输入了 Base
                    finalPromptList = [basePrompt];
                }
                else {
                    finalPromptList = segments;
                }
            }
            debugLog('prompt_segmented_and_merged', { mode: modeValue, count: finalPromptList.length, previews: finalPromptList.map(p => p.substring(0, 30) + "...") });
            // 3. 循环调用 API
            // 关键修复：确保 allAttachments 是一个可以被 FieldType.Attachment 接受的结构
            const allAttachments = [];
            // 使用 for...of 循环确保顺序执行
            for (let i = 0; i < finalPromptList.length; i++) {
                const currentPrompt = finalPromptList[i];
                debugLog('processing_segment', { index: i, prompt: currentPrompt.substring(0, 50), images_count: imageUrls.length });
                const payload = {
                    model: model,
                    prompt: currentPrompt,
                    size: "2K",
                    response_format: "url",
                    sequential_image_generation: "auto",
                    sequential_image_generation_options: {
                        max_images: 1 // 降低单次生成数量，避免超过附件总数限制 (5个)
                    },
                    stream: false,
                    watermark: true
                };
                if (imageUrls.length > 0) {
                    payload.image = imageUrls;
                }
                let response;
                try {
                    response = await context.fetch(API_ENDPOINT, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${apiKey}`
                        },
                        body: JSON.stringify(payload)
                    });
                }
                catch (netError) {
                    debugLog('network_error', { segment: i, error: String(netError) }, true);
                    continue; // 网络错误跳过当前段
                }
                const resText = await response.text();
                let resJson;
                try {
                    resJson = JSON.parse(resText);
                }
                catch (e) {
                    debugLog('json_parse_error', { segment: i, resText: resText.substring(0, 100) }, true);
                    continue; // JSON 解析失败跳过当前段
                }
                if (!response.ok || resJson.error) {
                    // 记录 API 错误，但继续执行后续段落 (Best Effort)
                    debugLog('api_error_skip', { segment: i, status: response.status, error: resJson.error || resJson }, true);
                    continue;
                }
                const generatedData = resJson.data;
                if (generatedData && Array.isArray(generatedData)) {
                    const segmentAttachments = generatedData.map((item, idx) => ({
                        name: `seg${i + 1}_img${idx}_${Date.now()}.png`,
                        content: item.url,
                        contentType: "attachment/url"
                    }));
                    allAttachments.push(...segmentAttachments);
                }
            }
            debugLog('execution_finish', { total_attachments: allAttachments.length });
            // 确保返回的数据不为空
            if (allAttachments.length === 0) {
                throw new Error("No images generated (All segments failed). Check logs for details.");
            }
            // 限制返回的附件数量最多为 5 个 (多维表格字段限制)
            const limitedAttachments = allAttachments.slice(0, 5);
            if (limitedAttachments.length < allAttachments.length) {
                debugLog('attachments_truncated', { original: allAttachments.length, limited: 5 });
            }
            return {
                code: block_basekit_server_api_1.FieldCode.Success,
                data: limitedAttachments
            };
        }
        catch (e) {
            debugLog('execution_error', { error: String(e), stack: e.stack }, true);
            return {
                code: block_basekit_server_api_1.FieldCode.Error,
                // data: { error: String(e) } 
            };
        }
    },
});
exports.default = block_basekit_server_api_1.basekit;
/**
 *               ╔═══════════════════════════════════════════════╗
 *               ║  👑 anzi专属后宫团开发by:anzi 👑             ║
 *               ╚═══════════════════════════════════════════════╝
 */
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5kZXguanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyIuLi8uLi8uLi9zcmMvaW5kZXgudHMiXSwibmFtZXMiOltdLCJtYXBwaW5ncyI6Ijs7QUFBQSxtRkFBK0g7QUFDL0gsTUFBTSxFQUFFLENBQUMsRUFBRSxHQUFHLGdDQUFLLENBQUM7QUFFcEIseUJBQXlCO0FBQ3pCLE1BQU0sWUFBWSxHQUFHLDZEQUE2RCxDQUFDO0FBRW5GLFVBQVU7QUFDVixrQ0FBTyxDQUFDLGFBQWEsQ0FBQyxDQUFDLDJCQUEyQixDQUFDLENBQUMsQ0FBQztBQUVyRCxrQ0FBTyxDQUFDLFFBQVEsQ0FBQztJQUNmLGdCQUFnQjtJQUNoQixJQUFJLEVBQUU7UUFDSixRQUFRLEVBQUU7WUFDUixPQUFPLEVBQUU7Z0JBQ1AsUUFBUSxFQUFFLFNBQVM7Z0JBQ25CLE9BQU8sRUFBRSxPQUFPO2dCQUNoQixRQUFRLEVBQUUsS0FBSztnQkFDZixXQUFXLEVBQUUsT0FBTztnQkFDcEIsYUFBYSxFQUFFLE1BQU07Z0JBQ3JCLFdBQVcsRUFBRSxRQUFRO2dCQUNyQixZQUFZLEVBQUUsUUFBUTtnQkFDdEIsT0FBTyxFQUFFLE1BQU07YUFDaEI7WUFDRCxPQUFPLEVBQUU7Z0JBQ1AsUUFBUSxFQUFFLFNBQVM7Z0JBQ25CLE9BQU8sRUFBRSxVQUFVO2dCQUNuQixRQUFRLEVBQUUsUUFBUTtnQkFDbEIsV0FBVyxFQUFFLHVCQUF1QjtnQkFDcEMsYUFBYSxFQUFFLG1CQUFtQjtnQkFDbEMsV0FBVyxFQUFFLGtCQUFrQjtnQkFDL0IsWUFBWSxFQUFFLGVBQWU7Z0JBQzdCLE9BQU8sRUFBRSxPQUFPO2FBQ2pCO1lBQ0QsT0FBTyxFQUFFO2dCQUNQLFFBQVEsRUFBRSxTQUFTO2dCQUNuQixPQUFPLEVBQUUsUUFBUTtnQkFDakIsUUFBUSxFQUFFLE9BQU87Z0JBQ2pCLFdBQVcsRUFBRSxXQUFXO2dCQUN4QixhQUFhLEVBQUUsY0FBYztnQkFDN0IsV0FBVyxFQUFFLFdBQVc7Z0JBQ3hCLFlBQVksRUFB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