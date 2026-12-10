import { describe, it, expect, vi } from 'vitest'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

// useRuntimeConfig is auto-imported from Nuxt, which has no instance here.
vi.mock('#app/nuxt', async (orig) => ({
    ...(await orig<any>()),
    useRuntimeConfig: () => ({
        awsRegion: 'us-east-2',
        awsAccessKeyId: 'AKIAFAKEFAKEFAKEFAKE',
        awsSecretAccessKey: 'fakefakefakefakefakefakefakefakefakefake',
        s3Bucket: 'test-bucket',
    }),
}))

const { createUploadUrl } = await import('#server/utils/s3')

// Regression guard for the journal image upload.
//
// The AWS SDK adds a CRC32 checksum to PutObject by default. On a presigned url
// that checksum is computed with no body, so it encodes an EMPTY payload and S3
// rejects the browser's PUT with BadDigest. Our client opts out; if that opt-out
// is dropped, or an SDK upgrade changes the behaviour again, this test fails
// instead of uploads silently breaking in production.

describe('createUploadUrl', () => {
    it('carries no checksum parameters', async () => {
        const url = new URL(await createUploadUrl('bitacora/u-1/abc.png', 'image/png'))
        const params = [...url.searchParams.keys()]

        expect(params.filter(p => p.toLowerCase().includes('checksum'))).toEqual([])
    })

    it('signs a PUT for the configured bucket and key', async () => {
        const url = new URL(await createUploadUrl('bitacora/u-1/abc.png', 'image/png', 60))

        expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
        expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy()
        expect(url.searchParams.get('X-Amz-Expires')).toBe('60')
        expect(url.hostname).toBe('test-bucket.s3.us-east-2.amazonaws.com')
        expect(url.pathname).toBe('/bitacora/u-1/abc.png')
    })
})

describe('the SDK behaviour this guards against', () => {
    it('bakes the CRC32 of an empty body into a presigned PUT when checksums are on', async () => {
        // Pinned explicitly so the result does not depend on the SDK default or
        // on AWS_REQUEST_CHECKSUM_CALCULATION / ~/.aws/config on the machine.
        const client = new S3Client({
            region: 'us-east-2',
            credentials: { accessKeyId: 'AKIAFAKEFAKEFAKEFAKE', secretAccessKey: 'fakefakefakefakefakefakefakefakefakefake' },
            requestChecksumCalculation: 'WHEN_SUPPORTED',
        })
        const url = new URL(await getSignedUrl(
            client,
            new PutObjectCommand({ Bucket: 'test-bucket', Key: 'bitacora/u-1/abc.png', ContentType: 'image/png' }),
            { expiresIn: 60 },
        ))

        expect(url.searchParams.get('x-amz-checksum-crc32')).toBe('AAAAAA==')
    })
})
