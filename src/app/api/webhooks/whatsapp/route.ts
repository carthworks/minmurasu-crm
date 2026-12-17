import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { verifyMetaSignature } from '@/lib/security/webhook-signature';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (mode === 'subscribe' && verifyToken && token === verifyToken && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
}

// Meta webhook payloads are small; anything larger is rejected before hashing.
const MAX_BODY_BYTES = 1_000_000;

export async function POST(request: Request) {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  if (!appSecret) {
    // Fail closed: never accept unsigned payloads, even if the secret is misconfigured.
    console.error('WHATSAPP_APP_SECRET is not set; rejecting WhatsApp webhook.');
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
  }

  const signatureHeader = request.headers.get('x-hub-signature-256');
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return NextResponse.json({ error: 'Missing webhook signature' }, { status: 401 });
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  const signatureVerified = verifyMetaSignature(rawBody, signatureHeader, appSecret);
  if (!signatureVerified) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  let storageMode: 'supabase' | 'local-fallback' | 'none' = 'none';
  const adminBundle = await createAdminClient();
  if (adminBundle) {
    storageMode = adminBundle.isLocal ? 'local-fallback' : 'supabase';
    const { error } = await adminBundle.client.from('whatsapp_webhook_events').insert({
      event_type: 'whatsapp_cloud_webhook',
      payload,
      signature_verified: signatureVerified,
      processed_at: new Date().toISOString(),
    });
    if (error) {
      console.error('[whatsapp-webhook] failed to persist event', error.message);
    }
  }

  return NextResponse.json({ received: true, signatureVerified, storageMode });
}
