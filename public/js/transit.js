// Car-free routes from Philadelphia (30th Street Station).
//
// These are PLANNING ESTIMATES. Edit them here when schedules or fares change,
// then update CHECKED. Nothing else in the app stores transit data.
//
//   minutes  typical station-to-terminal time, no waiting
//   cost     [low, high] dollars, one person, one way
//   first    earliest realistic arrival at the terminal, minutes after midnight
//
// Confirmed from published fares (Dec 2026): SEPTA Airport Line $8.75, AirTrain JFK
// $8.75, LIRR CityTicket $5.25-$7.25, NYC subway $3. Amtrak varies by train and how
// early you book, so its range is a rough estimate, as are all first-arrival times.
export const CHECKED = '2026-12-28';

const h = (hour, min = 0) => hour * 60 + min;

export const TRANSIT = {
  PHL: { mode: 'train', minutes: 25, cost: [9, 9], first: h(5, 15), route: 'SEPTA Airport Line', link: 'https://www.septa.org/schedules/' },
  EWR: { mode: 'train', minutes: 80, cost: [25, 75], first: h(7, 45), route: 'Amtrak to Newark Airport station, then AirTrain', note: 'Direct trains are infrequent. Others need a transfer and take longer.', link: 'https://www.amtrak.com/' },
  TTN: { mode: 'train + bus', minutes: 90, cost: [13, 30], first: h(7, 45), route: 'SEPTA to West Trenton, then NJ Transit 608 bus or a short rideshare', note: 'Only works if the bus lines up. The higher cost assumes a rideshare.', link: 'https://www.septa.org/schedules/' },
  BWI: { mode: 'train', minutes: 105, cost: [20, 70], first: h(7, 45), route: 'Amtrak to BWI Airport station, then free shuttle', link: 'https://www.amtrak.com/' },
  JFK: { mode: 'train', minutes: 130, cost: [35, 105], first: h(8, 30), route: 'Amtrak to New York Penn, LIRR to Jamaica, AirTrain', link: 'https://www.amtrak.com/' },
  LGA: { mode: 'train + bus', minutes: 145, cost: [25, 95], first: h(8, 30), route: 'Amtrak to New York Penn, subway, then Q70 bus', link: 'https://www.amtrak.com/' },
};
export const PHILLY = Object.keys(TRANSIT);

/** Estimated transit cost for the group. Each airport in `trips` is one one-way ride. */
export function transitCost(trips, travelers) {
  let low = 0, high = 0;
  for (const code of trips) {
    const t = TRANSIT[code];
    if (!t) return null;
    low += t.cost[0] * travelers;
    high += t.cost[1] * travelers;
  }
  return { low, high };
}
export const costText = (c) => (c.low === c.high ? `$${c.low}` : `$${c.low}–${c.high}`);
