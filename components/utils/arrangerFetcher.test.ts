import ajax from './ajax';
import createArrangerFetcher from './arrangerFetcher';

jest.mock('./ajax', () => ({ __esModule: true, default: { post: jest.fn() } }));

const mockedPost = ajax.post as jest.MockedFunction<typeof ajax.post>;

const answer = (status: number, headers: Record<string, string> = {}, data: unknown = {}) => ({ data, headers, status });
const failure = (status: number, headers: Record<string, string> = {}, data: unknown = {}) =>
	Object.assign(new Error(`status ${status}`), { response: answer(status, headers, data) });

const query = (page: number) => ({ body: { page }, endpoint: 'graphql' });

beforeEach(() => {
	jest.clearAllMocks();
});

describe('createArrangerFetcher', () => {
	it("sends a request through the proxy route under the catalogue, and returns Arranger's data", async () => {
		mockedPost.mockResolvedValue(answer(200, {}, { rows: [1] }) as any);
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', proxyPath: '/api/protected/arranger-search' });

		expect(await fetcher(query(1))).toEqual({ rows: [1] });
		expect(mockedPost.mock.calls[0][0]).toBe('/api/protected/arranger-search/donor/graphql');
	});

	it('reaches a single-catalogue Arranger at its root', async () => {
		mockedPost.mockResolvedValue(answer(200, {}, { rows: [1] }) as any);
		const fetcher = createArrangerFetcher({ cataloguePath: '', proxyPath: '/api/protected/arranger-search' });

		await fetcher(query(1));
		expect(mockedPost.mock.calls[0][0]).toBe('/api/protected/arranger-search/graphql');
	});

	it('reports a refusal once, and sends nothing more after it', async () => {
		mockedPost.mockRejectedValue(failure(401));
		const onAccessProblem = jest.fn();
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', onAccessProblem, proxyPath: '/p' });

		await expect(fetcher(query(1))).rejects.toBeDefined();
		await Promise.allSettled([fetcher(query(1)), fetcher(query(2)), fetcher(query(3)), fetcher(query(4))]);

		expect(mockedPost).toHaveBeenCalledTimes(1);
		expect(onAccessProblem).toHaveBeenCalledTimes(1);
		expect(onAccessProblem).toHaveBeenCalledWith('refused');
	});

	it('reports a session end, and sends nothing more after it', async () => {
		mockedPost.mockRejectedValue(failure(401, { 'x-stage-session': 'ended' }));
		const onAccessProblem = jest.fn();
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', onAccessProblem, proxyPath: '/p' });

		await expect(fetcher(query(1))).rejects.toBeDefined();
		await Promise.allSettled([fetcher(query(1)), fetcher(query(2))]);

		expect(mockedPost).toHaveBeenCalledTimes(1);
		expect(onAccessProblem).toHaveBeenCalledWith('session-ended');
	});

	it('reports the identity provider being unavailable, and still allows later requests', async () => {
		mockedPost
			.mockRejectedValueOnce(failure(503, {}, { error: 'identity_provider_unavailable' }))
			.mockResolvedValueOnce(answer(200, {}, { rows: [] }) as any);
		const onAccessProblem = jest.fn();
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', onAccessProblem, proxyPath: '/p' });

		await expect(fetcher(query(1))).rejects.toBeDefined();
		expect(await fetcher(query(2))).toEqual({ rows: [] });
		expect(onAccessProblem).toHaveBeenCalledWith('identity-unavailable');
	});

	it("reports access that can't be confirmed for the bridge's 503, and still allows later requests", async () => {
		mockedPost
			.mockRejectedValueOnce(failure(503, { 'retry-after': '5' }, 'Service Unavailable'))
			.mockResolvedValueOnce(answer(200, {}, { rows: [] }) as any);
		const onAccessProblem = jest.fn();
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', onAccessProblem, proxyPath: '/p' });

		await expect(fetcher(query(1))).rejects.toBeDefined();
		expect(await fetcher(query(2))).toEqual({ rows: [] });
		expect(onAccessProblem).toHaveBeenCalledWith('unconfirmed');
	});

	it('stops after a 403, as after a refusal', async () => {
		mockedPost.mockRejectedValue(failure(403));
		const onAccessProblem = jest.fn();
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', onAccessProblem, proxyPath: '/p' });

		await expect(fetcher(query(1))).rejects.toBeDefined();
		await Promise.allSettled([fetcher(query(2))]);

		expect(mockedPost).toHaveBeenCalledTimes(1);
		expect(onAccessProblem).toHaveBeenCalledWith('forbidden');
	});

	it('reports results served while access checks are unavailable', async () => {
		mockedPost.mockResolvedValue(answer(200, { 'usher-suspended': 'true' }, { rows: [] }) as any);
		const onLimitedResults = jest.fn();
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', onLimitedResults, proxyPath: '/p' });

		await fetcher(query(1));

		expect(onLimitedResults).toHaveBeenCalledWith(true);
	});

	it('does not cache a failure, so a later request is sent again', async () => {
		mockedPost.mockRejectedValueOnce(failure(500)).mockResolvedValueOnce(answer(200, {}, { rows: [2] }) as any);
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', proxyPath: '/p' });

		await expect(fetcher(query(1))).rejects.toBeDefined();
		expect(await fetcher(query(1))).toEqual({ rows: [2] });
	});

	it('reports every answer, success or failure, so a page can tell when a request has settled', async () => {
		mockedPost.mockResolvedValueOnce(answer(200, {}, { rows: [] }) as any).mockRejectedValueOnce(failure(500));
		const onAnswer = jest.fn();
		const fetcher = createArrangerFetcher({ cataloguePath: '/donor', onAnswer, proxyPath: '/p' });

		await fetcher(query(1));
		await expect(fetcher(query(2))).rejects.toBeDefined();

		expect(onAnswer).toHaveBeenCalledTimes(2);
	});
});
