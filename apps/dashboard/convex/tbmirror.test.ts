import { describe, expect, it } from "vitest";
import {
  isActive,
  type MirrorBooking,
  statusGroup,
  summarize,
} from "../lib/reservations/tableo-mirror";

const b = (o: Partial<MirrorBooking>): MirrorBooking => ({
  tid: 1,
  ref: "Google-AAA",
  day: "2026-12-04",
  time: "19:00",
  covers: 2,
  status: "accepted",
  statusLabel: "Accepted",
  area: "Indoor",
  tables: [],
  channel: "Google",
  guest: "A",
  visits: 1,
  comment: "",
  createdTs: 0,
  waiting: false,
  group: false,
  ...o,
});

describe("Tableo mirror", () => {
  it("groups Tableo statuses", () => {
    expect(statusGroup(b({ status: "accepted" }))).toBe("booked");
    expect(statusGroup(b({ status: "confirmed" }))).toBe("booked");
    expect(statusGroup(b({ status: "arrived_in_service" }))).toBe("arrived");
    expect(statusGroup(b({ status: "cancelled" }))).toBe("cancelled");
    expect(statusGroup(b({ status: "no_show" }))).toBe("noShow");
    expect(statusGroup(b({ status: "tentative" }))).toBe("pending");
    expect(statusGroup(b({ waiting: true }))).toBe("waiting");
    expect(isActive(b({ status: "cancelled" }))).toBe(false);
  });

  it("summarizes covers, channels, hours and returning guests", () => {
    const s = summarize([
      b({ tid: 1, covers: 2, time: "19:00", visits: 3 }),
      b({ tid: 2, covers: 5, time: "21:15", channel: "Tableo" }),
      b({ tid: 3, covers: 4, status: "cancelled" }),
      b({ tid: 4, covers: 6, status: "no_show" }),
    ]);
    expect(s).toMatchObject({
      bookings: 2,
      covers: 7,
      cancelled: 1,
      cancelledCovers: 4,
      noShows: 1,
      noShowCovers: 6,
      avgParty: 3.5,
      returning: 1,
      firstTime: 1,
    });
    expect(s.byHour).toEqual([
      { hour: 19, covers: 2 },
      { hour: 21, covers: 5 },
    ]);
    expect(s.byChannel[0]).toEqual({
      channel: "Tableo",
      bookings: 1,
      covers: 5,
    });
  });
});
