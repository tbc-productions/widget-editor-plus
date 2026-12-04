const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFluentField } = require('../helpers/fluent-source.cjs');

const uiPath = 'src/fluent/generated/other/sys-ui-page/sys_ui_page_widget_editor_assistant.now.ts';
const script = readFluentField(uiPath, 'clientScript');
const html = readFluentField(uiPath, 'html');
const id = number => number.toString(16).padStart(32, '0');
const slice = (start, end) => script.slice(script.indexOf(start), script.indexOf(end, script.indexOf(start)));

function harness(rows, primaryLabel = '', groups = []) {
    const ctrl = { favouriteGroups: groups, primary: { label: primaryLabel }, visibleRows: rows };
    const context = { ctrl, tableLabel: table => 'Label for ' + table };
    vm.createContext(context);
    vm.runInContext(
        slice('function sortGroupRecords(', '// Resolves live label') +
            slice('function normalizeGroupName(', '// True when the modal') +
            slice('ctrl.isDuplicateGroupName =', 'ctrl.exportFavouriteGroups =') +
            slice('ctrl.selectionGroupRecords =', 'ctrl.closeManageGroup ='),
        context
    );
    return ctrl;
}

const plain = value => JSON.parse(JSON.stringify(value));

test('Save Selection as Group opens a new group with the ticked records, sorted and named after the primary', () => {
    const rows = [
        { placeholder: true, checked: false },
        { checked: true, label: 'Home', primary: true, sys_id: id(1), table: 'sp_widget', tableLabel: 'Widget', updatedOn: '01/12/2026' },
        { checked: true, label: 'Zeta', sys_id: id(2), table: 'sys_script_include', tableLabel: 'Script Include' },
        { checked: true, label: 'Alpha', sys_id: id(3), table: 'sys_script_include', tableLabel: 'Script Include' },
        { checked: false, label: 'Skipped', sys_id: id(4), table: 'sys_script', tableLabel: 'Business Rule' },
        { checked: true, label: 'Gone', sys_id: id(5), table: 'sys_script', updateSetAction: 'DELETE' },
        { checked: true, label: 'Untitled table', sys_id: id(6), table: 'sys_ui_policy' },
    ];
    const ctrl = harness(rows, ' Home ');
    assert.equal(ctrl.selectionGroupRecords().length, 4);
    ctrl.saveSelectionAsGroup();
    assert.deepEqual(plain(ctrl.manageGroup), {
        id: null,
        isNew: true,
        name: 'Home',
        records: [
            { label: 'Untitled table', sys_id: id(6), table: 'sys_ui_policy', tableLabel: 'Label for sys_ui_policy' },
            { label: 'Alpha', sys_id: id(3), table: 'sys_script_include', tableLabel: 'Script Include' },
            { label: 'Zeta', sys_id: id(2), table: 'sys_script_include', tableLabel: 'Script Include' },
            { label: 'Home', sys_id: id(1), table: 'sp_widget', tableLabel: 'Widget', updatedOn: '01/12/2026' },
        ],
        refreshing: false,
        saving: false,
    });
    assert.notEqual(ctrl.manageGroup.records[1], rows[3], 'group records are copies, not live rows');
});

test('Save Selection as Group leaves the name blank when it would duplicate a group and does nothing without ticked records', () => {
    const row = { checked: true, label: 'Home', primary: true, sys_id: id(1), table: 'sp_widget', tableLabel: 'Widget' };
    const duplicate = harness([row], 'Home', [{ id: 'fav_1', name: ' home ', records: [] }]);
    duplicate.saveSelectionAsGroup();
    assert.equal(duplicate.manageGroup.name, '');
    assert.equal(duplicate.manageGroup.records.length, 1);

    const unnamed = harness([row]);
    unnamed.saveSelectionAsGroup();
    assert.equal(unnamed.manageGroup.name, '');

    const empty = harness([{ placeholder: true }, { ...row, checked: false }]);
    empty.saveSelectionAsGroup();
    assert.equal(empty.manageGroup, undefined);
});

test('Favourites offers Save Selection as Group, disabled until records are ticked', () => {
    const button = html.match(/<button[^>]*ng-click="ctrl\.saveSelectionAsGroup\(\)"[^>]*>[\s\S]*?<\/button>/)[0];
    assert.match(button, /ng-disabled="ctrl\.loadingInitial \|\| !ctrl\.selectionGroupRecords\(\)\.length"/);
    assert.match(button, /Save Selection as Group/);
    const panel = html.slice(html.indexOf("ctrl.activeSidebarTab === 'favourites'"), html.indexOf("ctrl.activeSidebarTab === 'info'"));
    assert.ok(panel.includes(button), 'the action sits in the Favourites panel');
});
