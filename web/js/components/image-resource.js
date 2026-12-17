/** Blob의 디코딩 검증 및 성공한 객체 URL의 소유권 이전. */
export async function decodeImageBlob(blob) {
    const url = URL.createObjectURL(blob);
    try {
        const loader = new Image();
        loader.src = url;
        await loader.decode();
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    }
    return url;
}
