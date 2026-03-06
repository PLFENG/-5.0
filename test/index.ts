import { testField, createFieldContext } from "@lark-opdev/block-basekit-server-api";

async function run() {
    const context = await createFieldContext();
    
    // Mock fetch for testing
    context.fetch = async (url: string, options: any) => {
        console.log(`[Mock Fetch] URL: ${url}`);
        const body = JSON.parse(options.body);
        console.log(`[Mock Fetch] Payload Prompt: ${body.prompt}`);
        
        // Return a mock response with 3 images
        return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
                data: [
                    { url: `https://example.com/img1_${Date.now()}.png` },
                    { url: `https://example.com/img2_${Date.now()}.png` },
                    { url: `https://example.com/img3_${Date.now()}.png` }
                ]
            }),
            json: async () => ({
                data: [
                    { url: `https://example.com/img1_${Date.now()}.png` },
                    { url: `https://example.com/img2_${Date.now()}.png` },
                    { url: `https://example.com/img3_${Date.now()}.png` }
                ]
            })
        } as any;
    };

    // Fill required context properties for TypeScript
    (context as any).baseSignature = "mock-sig";
    (context as any).baseID = "mock-base-id";
    (context as any).tableID = "mock-table-id";
    (context as any).packID = "mock-pack-id";

    console.log("Starting Test: Auto Segmentation with Title...");
    try {
        await testField({
            apiKey: "mock-api-key",
            model: "ep-test-model",
            // 测试包含标题的情况
            prompt: "【Title Line】\n0. Global Style: Cyberpunk;\n1. Scene A: Street;\n2. Scene B: Room",
            // 模拟 SingleSelect 传入对象
            segmentMode: { label: "智能分段", value: "auto" },
            refImages: [
                { name: "ref1.png", tmp_url: "http://ref.com/1.png" }
            ]
        }, context as any);
        console.log("Test Finished Successfully.");
    } catch (e) {
        console.error("Test Failed:", e);
    }
}

run();
