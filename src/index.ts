import { basekit, FieldType, field, FieldComponent, FieldCode, AuthorizationType } from '@lark-opdev/block-basekit-server-api';
const { t } = field;

// 定义 API 地址，默认使用火山引擎北京节点
const API_ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v3/images/generations';

// 添加域名白名单
basekit.addDomainList(['ark.cn-beijing.volces.com']);

basekit.addField({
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
      component: FieldComponent.Input,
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
      component: FieldComponent.Input,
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
      component: FieldComponent.Input, 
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
      component: FieldComponent.SingleSelect,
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
      component: FieldComponent.Input,
      props: {
        placeholder: '当选择自定义分段符时填写，如 ;',
      }
    },
    {
      key: 'refImages',
      label: t('refImages'),
      component: FieldComponent.FieldSelect, 
      props: {
        supportType: [FieldType.Attachment],
      },
    }
  ],
  // 定义捷径的返回结果类型 - 附件
  resultType: {
    type: FieldType.Attachment,
  },
  // 运行时逻辑
  execute: async (formItemParams, context) => {
    const { apiKey, model, prompt, refImages, segmentMode, separator } = formItemParams;
    
    // 结构化日志工具
    function debugLog(event: string, payload: any, isError = false) {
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
      let imageUrls: string[] = [];
      if (Array.isArray(refImages) && refImages.length > 0) {
        imageUrls = refImages.map((img: any) => img.tmp_url).filter((url: string) => url);
      }
      debugLog('ref_images_parsed', { count: imageUrls.length, urls: imageUrls });

      // 2. 解析 Prompt 分段
      // 逻辑更新：提取第一段作为“全局基调”，然后拼接到后续每一段
      let finalPromptList: string[] = [];
      const rawPrompt = String(prompt || "").trim();
      
      if (!rawPrompt) {
          throw new Error("Prompt is empty");
      }

      // 关键修复：segmentMode 可能是对象 {label: "...", value: "auto"} 也可能是字符串 "auto"
      let modeValue = 'none';
      if (typeof segmentMode === 'string') {
          modeValue = segmentMode;
      } else if (segmentMode && typeof segmentMode === 'object' && segmentMode.value) {
          modeValue = segmentMode.value;
      }

      let segments: string[] = [];
      if (modeValue === 'auto') {
        // 智能分段：按换行符分割
        segments = rawPrompt.split(/[\n]+/).map(p => p.trim()).filter(p => p);
      } else if (modeValue === 'custom' && separator) {
        segments = rawPrompt.split(separator).map(p => p.trim()).filter(p => p);
      } else {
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
      } else {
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
              } else {
                  finalPromptList.push(segments[i]);
              }
          }
      } else {
          // 只有一段，或者没有找到后续段落
          if (basePrompt && startIndex === segments.length) {
               // 只有 Base Prompt，没有后续？这通常不应该发生，或者用户只输入了 Base
               finalPromptList = [basePrompt];
          } else {
               finalPromptList = segments;
          }
      }
      
      debugLog('prompt_segmented_and_merged', { mode: modeValue, count: finalPromptList.length, previews: finalPromptList.map(p => p.substring(0, 30) + "...") });

      // 3. 循环调用 API
      // 关键修复：确保 allAttachments 是一个可以被 FieldType.Attachment 接受的结构
      const allAttachments: any[] = [];
      
      // 使用 for...of 循环确保顺序执行
      for (let i = 0; i < finalPromptList.length; i++) {
        const currentPrompt = finalPromptList[i];
        debugLog('processing_segment', { index: i, prompt: currentPrompt.substring(0, 50), images_count: imageUrls.length });

        const payload: any = {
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
        } catch (netError) {
             debugLog('network_error', { segment: i, error: String(netError) }, true);
             continue; // 网络错误跳过当前段
        }

        const resText = await response.text();
        let resJson;
        try {
            resJson = JSON.parse(resText);
        } catch (e) {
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
            const segmentAttachments = generatedData.map((item: any, idx: number) => ({
                name: `seg${i+1}_img${idx}_${Date.now()}.png`,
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
        code: FieldCode.Success,
        data: limitedAttachments
      };

    } catch (e: any) {
      debugLog('execution_error', { error: String(e), stack: e.stack }, true);
      return {
        code: FieldCode.Error,
        // data: { error: String(e) } 
      };
    }
  },
});
export default basekit;

/**
 *               ╔═══════════════════════════════════════════════╗
 *               ║  👑 anzi专属后宫团开发by:anzi 👑             ║
 *               ╚═══════════════════════════════════════════════╝
 */
