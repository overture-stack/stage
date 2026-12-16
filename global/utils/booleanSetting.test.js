const { readBooleanSetting } = require('./booleanSetting');

describe('readBooleanSetting', () => {
	it.each([['true'], ['TRUE'], ['True'], [' true'], ['true '], ['1'], [' 1 ']])('reads %p as on', (value) => {
		expect(readBooleanSetting(value)).toEqual({ isIgnored: false, isOn: true });
	});

	it.each([['false'], ['FALSE'], ['False'], ['0'], [' 0 '], [''], ['   '], [undefined]])(
		'reads %p as off, without ignoring it',
		(value) => {
			expect(readBooleanSetting(value)).toEqual({ isIgnored: false, isOn: false });
		},
	);

	it.each([['yes'], ['on'], ['no'], ['off'], ['ture'], ['2'], ['null'], ['truee']])(
		'reads %p as off and ignored, since it is not an accepted value',
		(value) => {
			expect(readBooleanSetting(value)).toEqual({ isIgnored: true, isOn: false });
		},
	);
});
