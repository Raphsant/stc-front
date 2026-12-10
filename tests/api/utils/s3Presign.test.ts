import { describe, it, expect } from 'vitest'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { S3_CLIENT_DEFAULTS } from '#server/utils/s3'

// Regression guard for the journal image upload.
//
// The AWS SDK adds a CRC32 checksum to PutObject by default. On a presigned url
// that checksum is computed with no body, so it encodes an EMPTY payload and S3
// rejects the browser's PUT with BadDigest. S3_CLIENT_DEFAULTS opts out; if an
// SDK upgrade changes that behaviour again, this test fails instead of uploads
// silently breaking in production.

const credentials = {
    accessKeyId: 'AKIAFAKEFAKEFAKEFAKE',
    secretAccessKey: 'fakefakefakefakefakefakefakefakefakefake',
}

async function presignPut(extra: Record<string, any> = {}) {
    const client = new S3Client({ region: 'us-east-2', credentials, ...extra })
    const url = await getSignedUrl(
        client,
        new PutObjectCommand({
            Bucket: 'test-bucket',
            Key: 'bitacora/u-1/abc.png',
            ContentType: 'image/png',
        }),
        { expiresIn: 60 },
    )
    return new URL(url)
}

describe('presigned upload urls', () => {
    it('carries no checksum parameters when built with our client defaults', async () => {
        const url = await presignPut(S3_CLIENT_DEFAULTS)
        const params = [...url.searchParams.keys()]

        expect(params).not.toContain('x-amz-checksum-crc32')
        expect(params).not.toContain('x-amz-sdk-checksum-algorithm')
        expect(params.filter(p => p.includes('checksum'))).toEqual([])
    })

    it('still signs the request itself', async () => {
        const url = await presignPut(S3_CLIENT_DEFAULTS)

        expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
        expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy()
        // virtual-hosted-style: the bucket lives in the hostname
        expect(url.hostname).toBe('test-bucket.s3.us-east-2.amazonaws.com')
        expect(url.pathname).toBe('/bitacora/u-1/abc.png')
    })

    it('documents the broken default this guards against', async () => {
        // Without the opt-out the SDK bakes in the CRC32 of an empty body.
        const url = await presignPut()
        expect(url.searchParams.get('x-amz-checksum-crc32')).toBe('AAAAAA==')
    })
})
