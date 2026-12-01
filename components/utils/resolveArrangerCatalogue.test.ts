import { cataloguePathOf, resolveArrangerCatalogue, selectedCatalogueOf } from './resolveArrangerCatalogue';

describe('resolveArrangerCatalogue', () => {
	it('resolves the single available catalogue', () => {
		const introspection = { catalogs: { 'catalogue-a': { status: 'available' } } };

		expect(resolveArrangerCatalogue(introspection)).toEqual({
			status: 'resolved',
			catalogueId: 'catalogue-a',
		});
	});

	it('returns none when the only registered catalogue has failed', () => {
		const introspection = { catalogs: { 'catalogue-a': { status: 'failed' } } };

		expect(resolveArrangerCatalogue(introspection)).toEqual({ status: 'none' });
	});

	it('returns none when the introspection response has no catalogs', () => {
		expect(resolveArrangerCatalogue({})).toEqual({ status: 'none' });
	});

	it('returns none when the introspection response is undefined', () => {
		expect(resolveArrangerCatalogue(undefined)).toEqual({ status: 'none' });
	});

	it('returns ambiguous with every available catalogue id when more than one is available', () => {
		const introspection = {
			catalogs: {
				'catalogue-a': { status: 'available' },
				'catalogue-b': { status: 'available' },
				'catalogue-c': { status: 'failed' },
			},
		};

		expect(resolveArrangerCatalogue(introspection)).toEqual({
			status: 'ambiguous',
			catalogueIds: ['catalogue-a', 'catalogue-b'],
		});
	});

	describe('with allowedCatalogueIdentifiers', () => {
		const introspection = {
			catalogs: {
				'catalogue-a': { documentType: 'participant', status: 'available' },
				'catalogue-b': { documentType: 'biosample', status: 'available' },
				'catalogue-c': { documentType: 'biosample', status: 'available' },
			},
		};

		it('matches by catalogue id', () => {
			expect(resolveArrangerCatalogue(introspection, ['catalogue-a'])).toEqual({
				status: 'resolved',
				catalogueId: 'catalogue-a',
			});
		});

		it('matches by document type', () => {
			expect(resolveArrangerCatalogue(introspection, ['participant'])).toEqual({
				status: 'resolved',
				catalogueId: 'catalogue-a',
			});
		});

		it('stays ambiguous when a document type matches more than one catalogue', () => {
			expect(resolveArrangerCatalogue(introspection, ['biosample'])).toEqual({
				status: 'ambiguous',
				catalogueIds: ['catalogue-b', 'catalogue-c'],
			});
		});

		it('mixes catalogue ids and document types in the same allowlist', () => {
			expect(resolveArrangerCatalogue(introspection, ['catalogue-a', 'biosample'])).toEqual({
				status: 'ambiguous',
				catalogueIds: ['catalogue-a', 'catalogue-b', 'catalogue-c'],
			});
		});

		it('returns none when nothing available matches any allowed value', () => {
			expect(resolveArrangerCatalogue(introspection, ['no-such-catalogue'])).toEqual({
				status: 'none',
			});
		});

		it('behaves exactly as the unrestricted case when given an empty list', () => {
			expect(resolveArrangerCatalogue(introspection, [])).toEqual(resolveArrangerCatalogue(introspection));
		});
	});
});

describe('selectedCatalogueOf', () => {
	const catalogues = [{ catalogueId: 'donor' }, { catalogueId: 'mutation' }];

	it('is the catalogue the URL names, when it is offered', () => {
		expect(selectedCatalogueOf(catalogues, 'mutation')).toEqual({ catalogueId: 'mutation' });
	});

	it('is the first catalogue when the URL names none', () => {
		expect(selectedCatalogueOf(catalogues, null)).toEqual({ catalogueId: 'donor' });
	});

	it('is the first catalogue when the URL names one that is not offered', () => {
		expect(selectedCatalogueOf(catalogues, 'expression')).toEqual({ catalogueId: 'donor' });
	});

	it('is nothing when no catalogue is offered', () => {
		expect(selectedCatalogueOf([], 'donor')).toBeUndefined();
	});
});

describe('cataloguePathOf', () => {
	it('is empty when Arranger serves its only catalogue at the root', () => {
		expect(cataloguePathOf({ catalogueId: 'donor', graphqlPath: '/graphql' })).toBe('');
	});

	it("is the catalogue's own path when Arranger serves several", () => {
		expect(cataloguePathOf({ catalogueId: 'donor', graphqlPath: '/donor/graphql' })).toBe('/donor');
	});

	it('falls back to the catalogue ID when Arranger advertises no paths', () => {
		expect(cataloguePathOf({ catalogueId: 'donor' })).toBe('/donor');
	});
});
