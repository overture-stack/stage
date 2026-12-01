import { checkManagementOperation } from './usherManagementOperations';

describe('checkManagementOperation', () => {
	it('allows an operation the contract names, with a method it accepts there', () => {
		expect(checkManagementOperation('/admin/resources/STUDY-A1/grants', 'GET')).toEqual({ allowed: true });
	});

	it('reads the path below the proxy prefix with or without its leading slash, and ignores the query', () => {
		expect(checkManagementOperation('admin/audit?after=2026-12-01&limit=50', 'GET')).toEqual({ allowed: true });
	});

	it('keeps a parameter holding an encoded slash as one segment, as the Controller reads it', () => {
		expect(checkManagementOperation('/admin/resources/a%2Fb/grants', 'GET')).toEqual({ allowed: true });
	});

	it('refuses a method the operation does not accept, naming the ones it does', () => {
		expect(checkManagementOperation('/admin/grants/g-1', 'GET')).toEqual({
			allowed: false,
			methods: ['DELETE', 'PATCH'],
			status: 405,
		});
	});

	it('refuses a path naming no operation', () => {
		expect(checkManagementOperation('/admin/unknown', 'GET')).toEqual({ allowed: false, status: 404 });
		expect(checkManagementOperation('/admin/resources/STUDY-A1/grants/extra', 'GET')).toEqual({
			allowed: false,
			status: 404,
		});
	});

	it("refuses the Controller's paths outside the Management API", () => {
		['/exchange', '/backchannel-logout', '/health/ready', '/notices'].forEach((path) =>
			expect(checkManagementOperation(path, 'GET')).toEqual({ allowed: false, status: 404 }),
		);
	});

	it('refuses an empty parameter', () => {
		expect(checkManagementOperation('/admin/resources//grants', 'GET')).toEqual({ allowed: false, status: 404 });
	});

	it('refuses a dot segment, plain or encoded, which a normalizer could resolve into another path', () => {
		['.', '..', '%2e', '%2E', '.%2E', '%2e.', '%2e%2E', '%2E%2e'].forEach((segment) =>
			expect(checkManagementOperation(`/admin/resources/${segment}/grants`, 'GET')).toEqual({
				allowed: false,
				status: 404,
			}),
		);
	});

	it('refuses a segment that cannot be decoded', () => {
		expect(checkManagementOperation('/admin/resources/%E0%A4%A/grants', 'GET')).toEqual({
			allowed: false,
			status: 404,
		});
	});
});
