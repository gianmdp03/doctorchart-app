import { makeTimeline, monday } from './agenda-timeline';
import type { AdministrativeBooking, SlotDay } from '../staff/staff.service';

const date = '2026-11-18';
const zone = 'America/Argentina/Buenos_Aires';
const period = (start: string, end: string) => ({
  start: date + 'T' + start + ':00-03:00',
  end: date + 'T' + end + ':00-03:00',
});
const booking: AdministrativeBooking = {
  ...period('07:20', '07:40'),
  id: '1',
  clinicId: '1',
  status: 'CANCELLED',
  version: '1',
  contactName: 'Ejemplo',
  contactPhone: '',
  createdAt: '',
  updatedAt: '',
};

describe('shared agenda timeline', () => {
  it('keeps configured split shifts visible and includes events outside opening hours', () => {
    const availability: SlotDay[] = [
      {
        date,
        slots: [],
        hours: [
          { start: '09:00', end: '12:00' },
          { start: '16:30', end: '18:00' },
        ],
      },
    ];
    const timeline = makeTimeline(monday(date), 7, availability, [booking], zone, false);
    expect(timeline.days).toHaveLength(7);
    expect(timeline.from).toBe(6 * 60 + 30);
    expect(timeline.to).toBe(18 * 60 + 30);
    expect(timeline.days[2].hours).toEqual([
      { from: 540, to: 720 },
      { from: 990, to: 1080 },
    ]);
    expect(timeline.days[2].entries[0].time).toBe('07:20');
  });

  it('keeps both a canceled booking and its newly available slot accessible', () => {
    const timeline = makeTimeline(
      date,
      1,
      [{ date, slots: [period('07:20', '07:40'), period('07:40', '08:00')] }],
      [booking],
      zone,
      false,
    );
    const [cancelled, available, following] = timeline.days[0].entries;
    expect(cancelled.lane).not.toBe(available.lane);
    expect(cancelled.laneCount).toBe(2);
    expect(cancelled.sharedCancellation).toBe(true);
    expect(available.sharedCancellation).toBe(true);
    expect(following.laneCount).toBe(1);
    expect(available.height).toBe(20);
  });

  it('shows the current hour between neighboring ticks on an empty agenda', () => {
    const timeline = makeTimeline(date, 1, [], [], zone, false, { date, hour: 720 });
    expect(timeline.ticks).toEqual([660, 720, 780]);
  });

  it('includes a later appointment and the current hour in the same range', () => {
    const later = { ...booking, ...period('16:00', '16:20') };
    const timeline = makeTimeline(date, 1, [], [later], zone, false, { date, hour: 720 });
    expect(timeline.ticks[0]).toBe(660);
    expect(timeline.ticks).toContain(960);
    expect(timeline.days[0].entries[0].time).toBe('16:00');
  });

  it('stays inside midnight and leaves other dates independent of the clock', () => {
    const late = makeTimeline(date, 1, [], [], zone, false, { date, hour: 1380 });
    expect(late.ticks).toEqual([1320, 1380]);
    expect(late.to).toBe(1440);
    const historical = makeTimeline(date, 1, [], [], zone, false, { date: '2026-11-19', hour: 720 });
    expect(historical.ticks).toEqual([540, 600, 660]);
  });

  it('keeps closure distinct from an empty day and expands through midnight', () => {
    const timeline = makeTimeline(date, 2, [{ date, slots: [], closed: true }], [], zone, true);
    expect(timeline.days.map((day) => day.closed)).toEqual([true, false]);
    expect(timeline.ticks[0]).toBe(0);
    expect(timeline.to).toBe(1440);
  });

  it('places an overlapping overbooking cleanly side-by-side with a regular booking in separate lanes', () => {
    const regular: AdministrativeBooking = { ...booking, id: '10', status: 'CONFIRMED', ...period('09:00', '09:30') };
    const over: AdministrativeBooking = { ...booking, id: '11', status: 'CONFIRMED', isOverbooking: true, ...period('09:00', '09:20') };
    const timeline = makeTimeline(date, 1, [], [over, regular], zone, false);
    const entries = timeline.days[0].entries;
    expect(entries).toHaveLength(2);
    expect(entries[0].booking?.id).toBe('10');
    expect(entries[1].booking?.id).toBe('11');
    expect(entries[0].lane).toBe(0);
    expect(entries[1].lane).toBe(1);
    expect(entries[0].laneCount).toBe(2);
    expect(entries[1].laneCount).toBe(2);
    expect(entries[0].sharedCancellation).toBe(false);
    expect(entries[1].sharedCancellation).toBe(false);
  });
});
