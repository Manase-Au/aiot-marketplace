import { toCsv } from './reports.module';

describe('toCsv', () => {
  const t = (rows: string[][]) => ({ title: 't', subtitle: 's', columns: ['A', 'B'], right: [], rows });

  it('quotes commas, quotes and newlines', () => {
    const out = toCsv(t([['a,b', 'say "hi"'], ['line1\nline2', 'x']]));
    expect(out).toContain('"a,b","say ""hi"""');
    expect(out).toContain('"line1\nline2",x');
  });

  it('neutralises spreadsheet formula injection from user-supplied text', () => {
    const out = toCsv(t([['=HYPERLINK("http://evil","x")', '+cmd|calc'], ['@SUM(1)', '-2+3']]));
    expect(out).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(out).toContain(`'+cmd|calc`);
    expect(out).toContain(`'@SUM(1)`);
    expect(out).toContain(`'-2+3`);
  });

  it('leaves genuine negative numbers alone and starts with a BOM so Excel reads UTF-8', () => {
    const out = toCsv(t([['-1500.00', 'ok']]));
    expect(out.startsWith('\uFEFF')).toBe(true);
    expect(out).toContain('-1500.00,ok');
  });
});
