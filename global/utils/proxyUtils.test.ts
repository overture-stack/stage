import http from 'http';
import { AddressInfo } from 'net';
import httpProxy from 'http-proxy';

import { INTERNAL_API_PROXY } from './constants';
import { removeFromPath } from './proxyUtils';

describe('removeFromPath', () => {
	it('keeps the rest of the raw request URL as it arrived, encoded slashes included', () => {
		expect(
			removeFromPath(
				`${INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT}/admin/resources/a%2Fb/grants?limit=5`,
				INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT,
			),
		).toBe('admin/resources/a%2Fb/grants?limit=5');
	});
});

describe('forwarding a path through http-proxy, as the protected proxy does', () => {
	it('delivers a parameter holding an encoded slash to the upstream still encoded', async () => {
		const received: string[] = [];
		const upstream = http.createServer((req, res) => {
			received.push(req.url ?? '');
			res.end();
		});
		await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
		const proxy = httpProxy.createProxyServer();
		const front = http.createServer((req, res) => {
			req.url = removeFromPath(req.url ?? '', INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT);
			proxy.web(req, res, { target: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}` });
		});
		await new Promise<void>((resolve) => front.listen(0, '127.0.0.1', resolve));

		await new Promise<void>((resolve, reject) =>
			http
				.get(
					{
						host: '127.0.0.1',
						path: `${INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT}/admin/resources/a%2Fb/grants`,
						port: (front.address() as AddressInfo).port,
					},
					(res) => res.resume().on('end', resolve),
				)
				.on('error', reject),
		);
		proxy.close();
		await new Promise((resolve) => front.close(resolve));
		await new Promise((resolve) => upstream.close(resolve));

		expect(received).toEqual(['/admin/resources/a%2Fb/grants']);
	});
});
