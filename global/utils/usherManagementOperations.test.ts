import { checkManagementOperation } from './usherManagementOperations';

describe('checkManagementOperation', () => {
	it('allows an operation called by the management UI, with the method it is called with', () => {
		expect(checkManagementOperation('/admin/resources/STUDY-A1/grants', 'GET')).toEqual({ allowed: true });
	});

	it('reads the path below the proxy prefix with or without its leading slash, and ignores the query', () => {
		expect(checkManagementOperation('admin/resources?after=STUDY-A1&limit=50', 'GET')).toEqual({ allowed: true });
	});

	it('keeps a parameter holding an encoded slash as one segment, as the Controller reads it', () => {
		expect(checkManagementOperation('/admin/resources/a%2Fb/grants', 'GET')).toEqual({ allowed: true });
	});

	it('refuses a method not accepted by the operation, naming the ones it accepts', () => {
		expect(checkManagementOperation('/admin/grants/g-1', 'PATCH')).toEqual({
			allowed: false,
			methods: ['DELETE'],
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

	it("allows the profile's listing of the person's own grants, by GET alone", () => {
		expect(checkManagementOperation('/admin/me/grants?limit=1000', 'GET')).toEqual({ allowed: true });
		expect(checkManagementOperation('/admin/me/grants', 'POST')).toEqual({
			allowed: false,
			methods: ['GET'],
			status: 405,
		});
	});

	it("refuses Management API operations called by neither the management UI nor Stage's own pages", () => {
		[
			['/admin/audit', 'GET'],
			['/admin/settings', 'PATCH'],
			['/admin/applications/app-1/keys', 'POST'],
			['/admin/imports/ego', 'POST'],
		].forEach(([path, method]) =>
			expect(checkManagementOperation(path, method)).toEqual({ allowed: false, status: 404 }),
		);
	});

	it("refuses the Controller's paths outside the Management API", () => {
		['/exchange', '/backchannel-logout', '/health/ready', '/notices'].forEach((path) =>
			expect(checkManagementOperation(path, 'GET')).toEqual({ allowed: false, status: 404 }),
		);
	});

	it('refuses an empty parameter', () => {
		expect(checkManagementOperation('/admin/resources//grants', 'GET')).toEqual({ allowed: false, status: 404 });
	});

	it('refuses a dot segment, plain or encoded, since a normalizer could resolve it into another path', () => {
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
