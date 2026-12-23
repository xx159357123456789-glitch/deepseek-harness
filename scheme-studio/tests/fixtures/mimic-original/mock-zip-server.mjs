/* mock-zip-server · 本地 HTTP 服务返回固定 ZIP 字节（⑰① 行为级测试用）
   content-disposition 带 .zip 文件名；不调 res.json() 的客户端才能完整拿到字节。 */
import { createServer } from 'node:http';

const ZIP_BYTES = Buffer.from([
  0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f,
  0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f, 0x40,
  0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x2e, 0x00, 0x00, 0x00,
  0x1e, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

export async function startMockZipServer() {
  let hitCount = 0;
  let jsonParsed = false;
  const srv = createServer((req, res) => {
    hitCount += 1;
    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-disposition': 'attachment; filename="mimic-analysis-report.zip"',
    });
    res.end(ZIP_BYTES);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${srv.address().port}/api/download-report`,
    zipBytes: ZIP_BYTES.length,
    get hitCount() { return hitCount; },
    stop() { srv.close(); },
  };
}
