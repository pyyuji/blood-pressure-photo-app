const ALLOWED_ORIGINS = [
  'https://pyyuji.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
];

function corsHeaders(origin) {
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function sanitizeValue(val) {
  if (typeof val !== 'number' || !Number.isInteger(val)) return null;
  return val >= 40 && val <= 260 ? val : null;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
        status: 405,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    if (!env.GEMINI_API_KEY) {
      return new Response(JSON.stringify({ error: 'GEMINI_API_KEY is not configured' }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    try {
      const body = await request.json();
      const { imageBase64, mimeType } = body || {};
      if (!imageBase64 || !mimeType) {
        return new Response(JSON.stringify({ error: 'Missing imageBase64 or mimeType' }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      const prompt = [
        'あなたは血圧計のデジタル表示を読み取るアシスタントです。',
        '写真内の表示とラベル（最高血圧/最低血圧/脈拍、SYS/DIA/PULSE 等）を見て、次の3つの整数をJSONで返してください。',
        '- systolic: 最高血圧 (40〜260の整数、読めない場合はnull)',
        '- diastolic: 最低血圧 (40〜260の整数、読めない場合はnull)',
        '- pulse: 脈拍 (40〜260の整数、読めない場合はnull)',
        '注意:',
        '1. 数値の大小順で並べ替えないでください（最低血圧と脈拍が同値や逆転することがあります）。',
        '2. 縦並び・横並びのどちらの機種でも、ラベルや配置から正しく判別してください。',
        '3. 型番（例: 651）や時刻などの数字は含めないでください。',
      ].join('\n');

      const geminiUrl =
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${env.GEMINI_API_KEY}`;

      const geminiRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: imageBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                systolic: { type: 'INTEGER', nullable: true },
                diastolic: { type: 'INTEGER', nullable: true },
                pulse: { type: 'INTEGER', nullable: true },
              },
              required: ['systolic', 'diastolic', 'pulse'],
            },
          },
        }),
      });

      if (!geminiRes.ok) {
        return new Response(JSON.stringify({ error: `Gemini API error: ${geminiRes.status}` }), {
          status: 502,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      const data = await geminiRes.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      const parsed = JSON.parse(text);

      const result = {
        systolic: sanitizeValue(parsed.systolic),
        diastolic: sanitizeValue(parsed.diastolic),
        pulse: sanitizeValue(parsed.pulse),
      };

      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    } catch {
      return new Response(JSON.stringify({ error: 'Failed to analyze image' }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
  },
};
