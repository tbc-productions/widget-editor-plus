const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const root = 'src/fluent/generated/';
const client = fs.readFileSync(root + 'other/sys-ui-page/widget_editor_compare.client.js', 'utf8');
const html = fs.readFileSync(root + 'other/sys-ui-page/widget_editor_compare.html', 'utf8');
const ajax = fs.readFileSync(root + 'server-development/script-include/sys_script_include_widget_editor_ajax.server.js', 'utf8');
const markdown = fs.readFileSync(root + 'server-development/script-include/sys_script_include_widget_editor_markdown.server.js', 'utf8');
const keys = fs.readFileSync(root + 'keys.ts', 'utf8');
const between = (source, start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

test('update set Compare+ actions open the full page for local and retrieved sets', () => {
    for (const [file, table, key] of [
        ['sys_ui_action_compare_update_set.now.ts', 'sys_update_set', 'widget-editor-compare-update-set'],
        ['sys_ui_action_compare_remote_update_set.now.ts', 'sys_remote_update_set', 'widget-editor-compare-remote-update-set'],
    ]) {
        const source = fs.readFileSync(root + 'server-development/ui-action/' + file, 'utf8');
        assert.match(source, new RegExp("table: '" + table + "'"));
        assert.match(source, new RegExp("Now\\.ID\\['" + key + "'\\]"));
        assert.match(source, /roles: \['sp_admin'\]/);
        assert.match(source, /showContextMenu: true/);
        assert.match(source, new RegExp('ui_page\\.do\\?sys_id=51ec3d258363b61070b8b5dfeeaad36b&table=' + table + '&record_id='));
        assert.doesNotMatch(source, /da_iframe/);
        assert.match(keys, new RegExp("'" + key + "': \\{\\s*table: 'sys_ui_action'"));
    }
});

test('update set mode is limited to the full page and client-callable scripts stay ES5', () => {
    assert.match(client, /var reviewSetTable =\s*!isEmbedded &&/);
    assert.match(client, /if \(reviewSetTable\) \{\s*_initReview\(\);\s*\} else \{\s*_loadRecord\(\);/);
    for (const source of [ajax, markdown]) {
        const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        assert.doesNotMatch(code, /\bconst |\blet |=>|`/);
    }
    for (const method of ['getReviewSets', 'getReviewComparison', 'getReviewXml']) assert.match(ajax, new RegExp(method + ': function'));
    assert.match(markdown, /getRelatedContext: function/);
    assert.match(markdown, /updateName: String\(gr\.getValue\('name'\)/);
    assert.match(markdown, /targetName: String\(gr\.getValue\('target_name'\)/);
});

test('update set mode hides record actions and keeps review controls out of the embedded overlay', () => {
    assert.match(html, /class="btn dc-merge-mode-btn" ng-if="ctrl\.canWrite &amp;&amp; !ctrl\.review\.active/);
    assert.match(html, /dc-merge-btn" ng-if="ctrl\.canStartMerge\(\) &amp;&amp; !ctrl\.merge &amp;&amp; !ctrl\.review\.active/);
    assert.match(html, /ng-if="ctrl\.canWrite &amp;&amp; !ctrl\.review\.active &amp;&amp; ctrl\.leftVersionId/);
    assert.match(html, /we-view-switch"[^>]*\s+ng-if="!ctrl\.isEmbedded/);
    assert.match(html, /class="we-related-footer"[^>]*\s+ng-if="!ctrl\.isEmbedded/);
    assert.match(client, /function _loadRelated\(\) \{\s*if \(isEmbedded/);
    assert.match(html, /<li class="dropdown-header" role="presentation">AI Assistant<\/li>/);
    assert.doesNotMatch(between(html, '/* Update set review */', '</style>'), /[^-]>\s*[.#a-z]/);
});

function filterContext() {
    const context = { ctrl: {} };
    vm.runInNewContext(
        between(client, 'const FILTER_OPERATORS', 'function _readViewed()') +
            between(client, 'function _filterField(', 'ctrl.isReviewViewed =') +
            ';this.match = _rowMatchesFilter; this.utcToLocal = _utcToLocal;',
        context
    );
    return context;
}

test('the single filter condition matches text, choices and local date-times', () => {
    const { match, utcToLocal, ctrl } = filterContext();
    const row = { action: 'DELETE', createdBy: 'Maya', targetName: 'Incident list', updatedBy: '', updatedOn: '2026-03-04 05:06:07' };
    assert.equal(match(row, null), true);
    assert.equal(match(row, { field: 'action', operator: 'is', value: 'DELETE' }), true);
    assert.equal(match(row, { field: 'action', operator: 'is_not', value: 'DELETE' }), false);
    assert.equal(match(row, { field: 'targetName', operator: 'contains', value: 'INCIDENT' }), true);
    assert.equal(match(row, { field: 'targetName', operator: 'starts_with', value: 'list' }), false);
    assert.equal(match(row, { field: 'targetName', operator: 'ends_with', value: 'list' }), true);
    assert.equal(match(row, { field: 'updatedBy', operator: 'empty', value: '' }), true);
    assert.equal(match(row, { field: 'createdBy', operator: 'not_empty', value: '' }), true);
    const local = utcToLocal(row.updatedOn);
    assert.match(local, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.equal(match(row, { field: 'updatedOn', operator: 'at_or_after', value: local }), true);
    assert.equal(match(row, { field: 'updatedOn', operator: 'after', value: local }), false);
    assert.equal(match(row, { field: 'updatedOn', operator: 'on', value: local.slice(0, 10) + ' 00:00:00' }), true);
    assert.equal(match({ updatedOn: '' }, { field: 'updatedOn', operator: 'before', value: local }), false);
    ctrl.review = { filter: { field: 'updatedOn', operator: 'is', value: 'x' } };
    ctrl.onReviewFilterFieldChange();
    assert.equal(ctrl.review.filter.operator, 'at_or_after');
});

function treeContext(rows, viewed = {}) {
    const ctrl = { review: { applied: null, search: '', sets: [{ id: 'set' }], setName: 'Set', viewed } };
    const context = { ctrl, reviewSetId: 'set', _rowMatchesFilter: () => true };
    vm.runInNewContext(
        between(client, 'function _updateIdOf(', 'function _filterField(') +
            between(client, 'ctrl.isReviewViewed =', 'ctrl.reviewPosition =') +
            ';ctrl.review.tree = _buildReviewTree(rows); _refreshReviewTree();',
        Object.assign(context, { rows })
    );
    return ctrl.review;
}

test('the tree nests records under context parents that navigation skips', () => {
    const acl = { table: 'sys_security_acl', id: 'acl', inUpdateSet: false, type: 'Access Control', typeOrder: 1, name: 'incident.read' };
    const rows = [
        { table: 'sys_security_acl_role', id: 'r1', updateId: 'u1', name: 'itil', type: 'Access Role', ancestors: [acl], action: 'INSERT_OR_UPDATE', isNew: true, updatedOn: '1' },
        { table: 'sys_script', id: 's1', updateId: 'u2', name: 'Before', type: 'Business Rule', typeOrder: 0, ancestors: [], action: 'DELETE', updatedOn: '2' },
    ];
    const review = treeContext(rows, { u2: '2' });
    assert.deepEqual(Array.from(review.visible, item => item.label || item.name), ['Business Rule', 'Before', 'Access Control', 'incident.read', 'itil']);
    assert.deepEqual(Array.from(review.order, item => item.name), ['Before', 'itil']);
    const [businessRules, , accessControls, context, role] = review.visible;
    assert.equal(context.status, 'context');
    assert.equal(role.status, 'added');
    assert.equal(review.visible[1].status, 'deleted');
    assert.equal(businessRules.viewedCount, businessRules.matchCount);
    assert.equal(accessControls.viewedCount, 0);
    assert.equal(accessControls.matchCount, 1, 'context parents are not counted');
});

test('a viewed tick clears when the record changes again', () => {
    const rows = [{ table: 'sys_script', id: 's1', updateId: 'u1', name: 'Rule', type: 'Business Rule', ancestors: [], updatedOn: 'new' }];
    const review = treeContext(rows, { u1: 'old' });
    assert.equal(review.visible[0].viewedCount, 0);
});
