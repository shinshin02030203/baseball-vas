(function (root) {
  'use strict';
  const S = root.VasSurvey;
  const columns = [
    'Participant_ID', 'Name', 'Date', 'Pitch_Type', 'Rosin_Frequency', 'Rosin_Reason',
    'Pre_Unapplied_NPB', 'Pre_Unapplied_University', 'Pre_Unapplied_MLB',
    'Pre_Rosin_NPB', 'Pre_Rosin_University', 'Pre_Rosin_MLB',
    'Pre_PineResin_NPB', 'Pre_PineResin_University', 'Pre_PineResin_MLB',
    'Pre_Water_NPB', 'Pre_Water_University', 'Pre_Water_MLB',
    'Friction_Unapplied_Slip', 'Friction_Unapplied_Force',
    'Friction_Water_Slip', 'Friction_Water_Force',
    'Friction_Rosin_Slip', 'Friction_Rosin_Force',
    'Pitching_Unapplied_Slip', 'Pitching_Unapplied_Grip', 'Pitching_Unapplied_Force',
    'Pitching_Water_Slip', 'Pitching_Water_Grip', 'Pitching_Water_Force',
    'Pitching_Rosin_Slip', 'Pitching_Rosin_Grip', 'Pitching_Rosin_Force'
  ];
  function cell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[\s\ufeff\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }
  function row(record) {
    const basic = S.latest(S.screenOf(record, 'preBasic'));
    const info = basic ? basic.payload : {};
    const cells = [record.id, record.name, record.date, info.pitchType, info.rosinFrequency, info.rosinReason];
    S.screenIds.slice(1).forEach(function (key) {
      const confirmed = S.latest(S.screenOf(record, key));
      S.screens[key].items.forEach(function (item) {
        const value = confirmed && confirmed.payload[item[0]];
        cells.push(typeof value === 'number' ? value.toFixed(1) : '');
      });
    });
    return cells.map(cell).join(',');
  }
  function build(records) {
    return '\ufeff' + [columns.join(',')].concat(S.recordsSorted(records).map(row)).join('\r\n') + '\r\n';
  }
  function filename(id) {
    if (!id) return 'All_Participants_VAS.csv';
    return id.replace(/[<>:"/\\|?*]/g, '_').replace(/[. ]+$/g, '_') + '_VAS.csv';
  }
  root.VasCsv = { columns, build, filename };
}(typeof window === 'undefined' ? globalThis : window));
