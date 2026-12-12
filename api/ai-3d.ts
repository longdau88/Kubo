import { handleAi3dProxyRequest, type Ai3dProxyRequest } from '../src/core/ai/ai3dProxyHandler';

export const config = {
  maxDuration: 60,
};

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Ai3dProxyRequest;
    const result = await handleAi3dProxyRequest(body);

    if (result.kind === 'binary') {
      return new Response(result.buffer, {
        status: result.status,
        headers: {
          'Content-Type': result.contentType,
          'Cache-Control': 'no-store',
        },
      });
    }

    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : 'Yêu cầu JSON không hợp lệ.',
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  }
}
