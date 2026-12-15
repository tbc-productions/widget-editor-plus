import { UiAction } from '@servicenow/sdk/core'

UiAction({
    $id: Now.ID['widget-editor-compare-remote-update-set'],
    table: 'sys_remote_update_set',
    name: 'Compare+',
    actionName: 'compare_remote_update_set_plus',
    form: {
        showLink: true,
    },
    list: {
        showContextMenu: true,
    },
    client: {
        isClient: true,
        isUi11Compatible: true,
        onClick: 'compareUpdateSetPlus()',
    },
    comments: 'Reviews every record in this update set in Compare+.',
    order: 110,
    script: `function compareUpdateSetPlus() {
    var setSysId = typeof rowSysId !== 'undefined'
        ? rowSysId
        : gel('sys_uniqueValue').value;
    if (!setSysId) { return; }
    g_navigation.open(
        'ui_page.do?sys_id=51ec3d258363b61070b8b5dfeeaad36b&table=sys_remote_update_set&record_id=' + encodeURIComponent(setSysId),
        '_blank'
    );
}
`,
    showUpdate: true,
    showInsert: false,
    isolateScript: false,
    roles: ['sp_admin'],
})
