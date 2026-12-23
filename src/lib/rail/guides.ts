export interface RailGuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface RailGuideLink {
  href: string;
  label: string;
  description: string;
}

export interface RailGuide {
  slug: string;
  title: string;
  description: string;
  category: string;
  readingTime: string;
  publishedAt: string;
  updatedAt: string;
  intro: string;
  sections: RailGuideSection[];
  relatedLinks: RailGuideLink[];
}

export const RAIL_GUIDES: RailGuide[] = [
  {
    slug: "uk-train-carriage-crowding-guide",
    title: "How UK Train & Per-Carriage Crowding Data Works",
    description:
      "How Great Britain train operators measure carriage loading in real time, which operators publish per-carriage telemetry, and how live readings differ from historical crowding baselines.",
    category: "Crowding",
    readingTime: "6 min read",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    intro:
      "Modern commuter trains do far more than report whether they are running on time—many weigh every carriage or count passengers as they step through the doors. Understanding where those percentages come from helps you tell live sensor readings apart from typical historical busyness.",
    sections: [
      {
        heading: "1. How Trains Measure Passenger Load",
        paragraphs: [
          "UK train operators generate crowding percentages primarily through two onboard technologies: air-suspension bogie weighing (which measures the extra downward pressure exerted by passengers inside each carriage) and automated infrared or optical door-frame counters (which tally boardings and alightings at every stop).",
          "Both methods are normalised against each vehicle class's reference seating and standing capacity to produce a percentage. A reading around 50% generally indicates plenty of seats remaining; once a carriage crosses 80–100%, most seats are occupied and standing passengers begin clustering around vestibules.",
        ],
      },
      {
        heading: "2. Per-Carriage vs Whole-Train Operators",
        paragraphs: [
          "Not every Great Britain train operator publishes live crowding through National Rail Darwin—and those that do report at different levels of granularity. Operators including Elizabeth line, Thameslink, Southern, Great Northern, Gatwick Express, GWR, Southeastern, West Midlands Railway, London Northwestern Railway, Chiltern Railways, and London Overground supply live loading feeds.",
          "Where per-carriage sensor data is published, raily.co.uk shows each individual coach fill so you can walk straight to the quietest section of the platform. Where only a whole-train average is available, a uniform silhouette fill indicates the overall load across the train without inventing per-coach splits.",
        ],
      },
      {
        heading: "3. Live Telemetry vs Historical Baselines",
        paragraphs: [
          "Live readings are only available for trains actively running right now. For upcoming departures, completed runs, and route planning, raily.co.uk pairs Rail Data Marketplace historical passenger loading datasets (including Elizabeth line Class 345 and South Western Railway), TfL NUMBAT 15-minute station flows, and our rolling 90-day observed rollups.",
          "To prevent confusion, live sensor readings are always highlighted in green / solid live capacity fills, while typical historical baselines and past observed trains appear in muted monochrome or diagonally striped fills. Routes without live or historical loading feeds are never fabricated.",
        ],
      },
      {
        heading: "4. Why Short-Formations Spike Crowding",
        paragraphs: [
          "A train running with 5 carriages instead of its scheduled 10 doesn't carry half the passengers—it forces the same peak commuter wave into half the floor space. Checking carriage count alongside percentage load helps spot short-formed workings before you step onto the platform.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/crowding",
        label: "Live Crowding Hub",
        description: "Inspect active per-carriage trains and operator sensor coverage right now.",
      },
      {
        href: "/stats",
        label: "Network Crowding Statistics",
        description: "Compare crowding across operators, days of the week, and peak hours.",
      },
      {
        href: "/about",
        label: "Methodology & Sources",
        description: "Read how raily.co.uk validates Darwin, Consist, RDM, and TfL NUMBAT feeds.",
      },
    ],
  },
  {
    slug: "quieter-commute-crowding-patterns",
    title: "Finding a Quieter Carriage & Avoiding Peak Crush Hours",
    description:
      "Practical patterns for beating crowded UK commuter trains: platform pinch points, midweek hybrid-work peaks, and shifting your departure by 10–15 minutes.",
    category: "Commuter Tips",
    readingTime: "5 min read",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    intro:
      "Even on the busiest Great Britain commuter lines, crowding is rarely spread evenly along the platform or across the morning peak. Small changes—moving two carriage lengths forward or catching the train ten minutes earlier—often make the difference between standing in a vestibule and getting a seat.",
    sections: [
      {
        heading: "1. Walk Away From the Concourse & Escalator Pinch Points",
        paragraphs: [
          "Passengers naturally board whichever carriage lines up with the station entrance, footbridge, or terminus buffer stops. On outbound evening departures from major London termini, the rear coaches closest to the ticket gates frequently hit standing room only while the front coaches leave with empty seats.",
          "Using per-carriage silhouettes on corridor and live train pages shows which exact coaches consistently run lighter for your boarding station—pay attention to coach numbering order rather than guessing front versus back.",
        ],
      },
      {
        heading: "2. The Tuesday–Thursday Hybrid Peak",
        paragraphs: [
          "Post-pandemic commuting concentrates office attendance midweek. Across most commuter networks, Tuesday, Wednesday, and Thursday mornings and evenings now record noticeably higher peak loads than Monday or Friday. If your schedule has flexibility, checking the day-of-week breakdown on a corridor's Route History tab quickly highlights how much quieter Mondays and Fridays are.",
        ],
      },
      {
        heading: "3. Shifting Your Departure by 10–15 Minutes",
        paragraphs: [
          "Peak demand spikes sharply rather than sitting flat across a two-hour window. One fast service arriving just before 09:00 can be near capacity while the stopping or slightly earlier service twelve minutes away runs much lighter.",
          "Use the clickable timeline bar chart on any corridor page to compare adjacent departures side by side—each slot shows typical baseline capacity alongside live load when a train is running.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/crowding",
        label: "Browse Commuter Corridors",
        description: "Check live carriage fills and adjacent departure slots.",
      },
      {
        href: "/stats",
        label: "Hybrid-Work Demand Curves",
        description: "Explore busiest trains right now and weekday vs hour patterns.",
      },
      {
        href: "/guides/uk-train-carriage-crowding-guide",
        label: "How Crowding Data Works",
        description: "Understand bogie load weighing, counters, and baseline fills.",
      },
    ],
  },
  {
    slug: "delay-repay-complete-guide",
    title: "Complete Guide to UK Rail Delay Repay & Train Refunds",
    description:
      "How UK Delay Repay works: 15-minute vs 30-minute operator thresholds, single and return ticket refund tiers, split tickets, missed connections, and how to verify arrival times.",
    category: "Compensation",
    readingTime: "6 min read",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    intro:
      "Delay Repay is Great Britain's national rail compensation scheme for delayed and cancelled train journeys. Unlike older Passenger's Charter arrangements that waived claims during bad weather or third-party incidents, Delay Repay pays out regardless of what caused the delay—provided your train arrived late enough at your destination against the timetable.",
    sections: [
      {
        heading: "1. 15-Minute vs 30-Minute Operator Thresholds",
        paragraphs: [
          "The minimum delay needed to claim depends on the train operating company (TOC) responsible for the delayed leg of your journey. Most National Rail franchises now operate Delay Repay 15, while several long-distance, open-access, and devolved operators use a 30-minute or 60-minute threshold.",
          "Under Delay Repay 15 (used by Avanti West Coast, Great Western Railway, South Western Railway, Southeastern, Thameslink, Southern, Great Northern, Gatwick Express, Northern, TransPennine Express, East Midlands Railway, Greater Anglia, Chiltern Railways, c2c, West Midlands Railway, London Northwestern Railway, Transport for Wales, and Heathrow Express), you can claim from 15 minutes late. Operators on Delay Repay 30 (including LNER, CrossCountry, ScotRail, Hull Trains, Lumo, and Caledonian Sleeper) start compensation at 30 minutes, while Grand Central operates a 60-minute threshold. Elizabeth line and London Overground offer Service Delay Refunds through TfL for delays of 30 minutes or more.",
        ],
        bullets: [
          "15–29 minutes late (Delay Repay 15 operators only): 25% of a single fare (or 12.5% of a return ticket).",
          "30–59 minutes late: 50% of a single fare (or 25% of a return ticket).",
          "60–119 minutes late: 100% of a single fare (or 50% of a return ticket).",
          "120+ minutes late: 100% of a full return ticket (both outbound and return legs).",
        ],
      },
      {
        heading: "2. How Delay Is Measured at Your Final Station",
        paragraphs: [
          "Compensation is calculated based on the actual arrival time at your final destination station compared with the scheduled arrival time on the itinerary you intended to take. Even if a train left 20 minutes late, if it made up time en route and arrived 13 minutes late, a Delay Repay 15 claim will usually be rejected.",
          "Conversely, if a service is cancelled or terminated short and you have to wait for the next available train, your delay is measured from when you actually arrive at your destination on the replacement service compared with your original planned arrival time.",
        ],
      },
      {
        heading: "3. Split Tickets, Season Tickets & Missed Connections",
        paragraphs: [
          "You are still protected by Delay Repay when travelling on split tickets (multiple tickets combined for one through journey) or connecting across different train operators. The National Rail Conditions of Travel allow you to combine valid tickets for a single journey provided you allow the minimum connection time at interchange stations.",
          "If a delay on your first train causes you to miss a valid connection and arrive late at your final destination, you submit one claim to the operator whose train caused the initial delay, including screenshots or photos of all tickets used in the journey. Season ticket holders receive compensation based on a proportional daily value of their weekly, monthly, or annual pass.",
        ],
      },
      {
        heading: "4. Claiming Within 28 Days & Checking Confirmed Actuals",
        paragraphs: [
          "Almost all UK rail operators require Delay Repay claims to be submitted within 28 days of the disrupted journey. Keep your physical paper ticket, e-ticket PDF, or booking reference until the payout arrives in your bank account or PayPal.",
          "Before submitting a claim, it helps to verify the exact confirmed arrival time recorded in National Rail Darwin rather than relying on live forecast estimates shown mid-journey. You can look up historical services, exact arrival delay minutes, and direct links to every operator's official claim portal on raily.co.uk.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/delay-repay",
        label: "Delay Repay Checker",
        description: "Look up eligible services, delay minutes, and operator portals.",
      },
      {
        href: "/journey",
        label: "Journey & Through-Train Finder",
        description: "Check historical arrival delays across specific station pairs.",
      },
      {
        href: "/guides/uk-train-delay-reason-codes",
        label: "Delay Reason Codes Guide",
        description: "Learn what industry disruption codes mean and why Delay Repay still applies.",
      },
    ],
  },
  {
    slug: "uk-rail-punctuality-explained",
    title: "UK Rail Punctuality Explained: PPM, On-Time (1m/3m) & Cancellations",
    description:
      "Understand the difference between Public Performance Measure (PPM), Time to 3 minutes, On-Time arrivals, and ORR Cancellations Score on Great Britain railways.",
    category: "Performance Metrics",
    readingTime: "6 min read",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    intro:
      "If you check UK rail performance tables, you will quickly see several different percentages for the same operator or route—PPM, Within 3 Minutes, Within 1 Minute, and Cancellation Rate. Each metric answers a slightly different question about how reliably trains actually run.",
    sections: [
      {
        heading: "1. What Is Public Performance Measure (PPM)?",
        paragraphs: [
          "PPM has been the headline British rail punctuality benchmark for over two decades. It measures the percentage of planned passenger services that complete their entire scheduled route and arrive at their final destination within a sector-specific tolerance.",
          "For London & South East, Regional, Scotland, and Wales operators, a train passes PPM if it arrives less than 5 minutes late (4 minutes or less in whole-minute public feeds). For Long Distance operators such as Avanti West Coast, LNER, CrossCountry, GWR, EMR, and TransPennine Express, the PPM threshold is less than 10 minutes late (9 minutes or less). Any full cancellation or part cancellation counts as an automatic PPM failure regardless of arrival time.",
        ],
      },
      {
        heading: "2. Why 'Within 3 Minutes' and 'Within 1 Minute' Matter",
        paragraphs: [
          "Many commuters find PPM too generous—especially on high-frequency suburban routes where arriving 4 minutes late can still mean missing a tight bus or Underground connection, or on long-distance routes where a 9-minute delay counts as 'on time' under PPM.",
          "To give a clearer picture, the rail industry and Office of Rail and Road (ORR) also track 'Time to 3' (within 3 minutes of schedule) and 'On Time' (within 1 minute / no later than scheduled). Tracking both PPM and Within 3m lets you spot routes that technically pass PPM but routinely suffer 4–8 minute timetable drift.",
        ],
      },
      {
        heading: "3. How Full and Part Cancellations Are Weighted",
        paragraphs: [
          "Not all cancellations are equal. A train cancelled before departure or across more than half of its scheduled stops is a full cancellation (weighted as 1.0 in ORR Cancellations Score). A train that runs part of its route—either starting late, terminating short of its destination, or skipping intermediate stations—is a part cancellation (weighted as 0.5).",
          "Showing both the weighted ORR cancellation rate and separate counts of full versus part cancellations helps reveal 'skip-stopping' or short-turning practices that might otherwise hide behind headline arrival figures.",
        ],
      },
      {
        heading: "4. Why Concluded Services Are Used as the Denominator",
        paragraphs: [
          "When measuring live daily punctuality, including trains scheduled to depart later tonight in the denominator would artificially dilute cancellation and delay rates early in the morning. Using concluded services—trains that have either recorded a confirmed destination arrival or been marked full or part cancelled—ensures intraday figures stay honest and comparable to full-day and 30-day totals.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/reliability",
        label: "Reliability Leaderboards",
        description: "Compare UK operators and routes by PPM, On-Time 3m, and cancellations.",
      },
      {
        href: "/about",
        label: "Methodology & ORR Comparison",
        description: "Read the technical validation rules behind raily.co.uk metrics.",
      },
      {
        href: "/guides/comparing-uk-train-operators",
        label: "Comparing UK Train Operators",
        description: "How to read operator league tables fairly across sectors.",
      },
    ],
  },
  {
    slug: "uk-train-delay-reason-codes",
    title: "UK Train Delay & Cancellation Reason Codes Explained",
    description:
      "What National Rail Darwin delay and cancellation reason messages mean, how infrastructure vs fleet vs weather causes differ, and what they mean for passengers.",
    category: "Disruptions",
    readingTime: "5 min read",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    intro:
      "When a train is delayed or cancelled, National Rail Darwin broadcasts a standardised reason code explaining why—ranging from signalling faults and overhead wire damage to train crew availability and severe weather. Understanding these categories helps distinguish recurring route bottlenecks from one-off incidents.",
    sections: [
      {
        heading: "1. Infrastructure & Signalling Faults",
        paragraphs: [
          "Track, signalling, points, level-crossing, and overhead line equipment (OLE) issues are managed by Network Rail rather than individual train operators. On busy junctions and Victorian-era approach throats outside major termini, a single points failure can trigger knock-on reactionary delays across multiple operators for hours.",
          "Look at a route's 30-day top delay causes on raily.co.uk: if signalling or points failures appear repeatedly, the route is experiencing structural infrastructure congestion rather than isolated rolling stock trouble.",
        ],
      },
      {
        heading: "2. Operator Fleet & Crew Causes",
        paragraphs: [
          "Train faults, late release from depot, awaiting a member of train crew, and short-notice crew sickness fall within the train operator's control. High shares of crew-related cancellations—particularly at weekends or late evenings—often point to tight driver/guard rostering or rest-day working disputes.",
        ],
      },
      {
        heading: "3. External, Weather & Trespass Incidents",
        paragraphs: [
          "Severe winds, flooding, autumn leaf fall ('slippery rails'), trespassers on the railway, and emergency services attending an incident are external causes. While operators cannot prevent extreme weather or trespass, they are still required to run contingency timetables safely and pay Delay Repay when services run late or are cancelled.",
        ],
        bullets: [
          "Does the reason code affect Delay Repay? No—under Delay Repay, passengers can claim regardless of whether Network Rail, the train operator, or severe weather caused the delay.",
          "Reactionary delays ('awaiting incoming train'): often caused when an earlier disruption traps rolling stock out of position on tightly turn-around diagrams.",
          "Pre-cancelled vs on-the-day cancellations: advance timetable changes published the night before may follow ticket refund/rebooking rules rather than Delay Repay.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/reliability",
        label: "Explore Delay Causes by Route",
        description: "Inspect 24h, 7d, and 30d route disruption rankings.",
      },
      {
        href: "/delay-repay",
        label: "Check Delay Repay Eligibility",
        description: "Verify qualifying delays and find your operator's claim form.",
      },
    ],
  },
  {
    slug: "uk-train-classes-and-formations",
    title: "UK Train Classes, Seating Capacity & Short-Formations Explained",
    description:
      "How Network Rail Consist data tracks train classes, carriage counts, fixed seating capacity, and why short-formed services happen on UK routes.",
    category: "Rolling Stock",
    readingTime: "5 min read",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    intro:
      "Knowing that a train is running on time is only half the story if half its scheduled carriages are missing. By combining live Darwin schedules with Network Rail's Passenger Train Allocation and Consist feed, passengers can see which train class is allocated to a service and how many carriages and seats are actually provided.",
    sections: [
      {
        heading: "1. What Is a Train Class & Unit Allocation?",
        paragraphs: [
          "In Great Britain, passenger trains are grouped into numbered classes—for example Class 390 Pendolinos on the West Coast Main Line, Class 800/801/802 IET/Azuma fleets on Great Western and East Coast routes, Class 700 Thameslink units, or Class 376 suburban trains in South East London.",
          "Each individual train unit has a unique 5- or 6-digit unit number. Operators sometimes couple two or three units together (such as 2 × 4-car units to form an 8-car train) for peak commuter services, then split them off-peak.",
        ],
      },
      {
        heading: "2. How Carriage Counts & Seating Capacity Are Tracked",
        paragraphs: [
          "Network Rail's Consist (RAVERS/WebGemini) data publishes the allocated unit numbers, vehicle lengths, and fixed passenger seating counts for scheduled runs. On multi-length fleets—such as Class 170, Class 350, or Class 756—you will often see several distinct formations observed across the day (for example 3-car, 6-car, or 9-car workings).",
          "Where train operators also publish live carriage loading percentages through Darwin, passengers can see real-time crowding levels alongside physical carriage and seat counts.",
        ],
      },
      {
        heading: "3. Why Short-Formed Trains Occur & How to Spot Them",
        paragraphs: [
          "A short-formation happens when a service is scheduled to run with, say, 8 or 10 carriages (two coupled units), but one unit suffers a technical defect or fails to couple in the depot, leaving a single 4- or 5-car train to carry peak demand.",
          "Checking a train class profile or route page before peak travel lets you spot whether a route routinely runs shorter formations than expected—or which operators are experiencing higher open WebGemini defect log counts.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/trains",
        label: "Train Classes & Formations",
        description: "Browse punctuality, seating capacity, and formations by UK train class.",
      },
      {
        href: "/about",
        label: "Consist Validation Methodology",
        description: "How raily.co.uk validates carriage counts and deduplicates WebGemini entries.",
      },
    ],
  },
  {
    slug: "checking-live-train-disruptions",
    title: "How to Check UK Train Disruptions & Route Reliability Before You Travel",
    description:
      "A practical workflow for checking live station boards, 30-day route punctuality, through-trains, and alternative departures before heading to the station.",
    category: "Passenger Tips",
    readingTime: "5 min read",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    intro:
      "Live departure boards tell you what is happening right now, but they rarely tell you whether an 08:15 commuter train is habitually five minutes late or whether a different operator on the same corridor has half the cancellation rate. Combining live status with 30-day route history gives you a much better edge.",
    sections: [
      {
        heading: "1. Check Both Direct Routes and Through-Trains",
        paragraphs: [
          "A route page shows services whose published origin and destination match your two stations. However, on many busy corridors—such as Reading to London Paddington, Darlington to Newcastle, or Wolverhampton to Birmingham—many of the fastest trains are actually long-distance through-trains that started further away.",
          "Using the Journey Lookup tool includes both terminating services and calling through-trains between any two stations, giving you the complete timetable and real arrival performance across all operators on that corridor.",
        ],
      },
      {
        heading: "2. Compare Today's Snapshot Against 7-Day and 30-Day Trends",
        paragraphs: [
          "A single-day (24h) view is great for spotting active disruption, signalling failures, or storm impacts happening today. Before booking an Advance ticket or planning a tight airport connection, switch to the 7-day or 30-day window on the route profile.",
          "Pay special attention to three figures together: PPM (broad reliability), Within 3m (connection-safe punctuality), and Cancellation Rate (whether trains are actually running at all).",
        ],
      },
      {
        heading: "3. Verify Past Running Times Before Leaving",
        paragraphs: [
          "On routes with an hourly or half-hourly cadence, checking the previous few departures today shows immediately whether delays are cascading down the line. If three consecutive trains are running 15+ minutes behind schedule, later departures turning around at the terminus are likely to inherit reactionary delays.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/crowding",
        label: "Live Train Crowding",
        description: "Check per-carriage busyness and upcoming departures by corridor.",
      },
      {
        href: "/journey",
        label: "Journey & Through-Train Lookup",
        description: "Search all direct and calling trains between any two UK stations.",
      },
      {
        href: "/reliability?tab=stations",
        label: "Station Live Boards",
        description: "Browse busiest UK stations and view live departures and arrivals.",
      },
    ],
  },
  {
    slug: "comparing-uk-train-operators",
    title: "Comparing UK Train Operators: Intercity, Commuter & Regional Performance",
    description:
      "How to interpret UK train operator reliability rankings fairly—accounting for PPM thresholds, network complexity, sample sizes, and Delay Repay policies.",
    category: "Performance Metrics",
    readingTime: "5 min read",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    intro:
      "Comparing Great Britain's train operators on a single table can be misleading without context. A self-contained shuttle operator runs under completely different operational pressures than a cross-country franchise sharing congested mixed-traffic main lines with freight and commuter trains.",
    sections: [
      {
        heading: "1. Account for Different PPM Thresholds",
        paragraphs: [
          "As noted in our methodology, Long Distance operators (including LNER, Avanti West Coast, CrossCountry, GWR, EMR, TransPennine Express, Hull Trains, Lumo, Grand Central, and Caledonian Sleeper) are measured against a <10-minute PPM threshold, whereas commuter and regional operators use a <5-minute threshold.",
          "When comparing an intercity operator against a London commuter franchise, look at the 'Within 3m' and 'Cancellation Rate' columns alongside PPM—they apply the exact same standard to every operator.",
        ],
      },
      {
        heading: "2. Watch Out for Small-Sample Noise",
        paragraphs: [
          "Open-access or niche operators such as Lumo, Hull Trains, Grand Central, Caledonian Sleeper, or Island Line operate far fewer daily services than Thameslink, Northern, or South Western Railway. On a single 24-hour snapshot, one cancelled train can swing a small operator's cancellation rate by 10 percentage points or more.",
          "Always switch to the 7-day or 30-day window when evaluating smaller operators or specific routes.",
        ],
      },
      {
        heading: "3. Factor In Delay Repay Generosity",
        paragraphs: [
          "Two operators on the same corridor can offer different passenger protection. On routes shared by a Delay Repay 15 operator and a Delay Repay 30 operator, a 20-minute arrival delay entitles you to a 25% single-fare refund with one operator and £0 with the other. Checking operator profiles before booking flexible or operator-specific tickets can save money when routes are disrupted.",
        ],
      },
    ],
    relatedLinks: [
      {
        href: "/reliability?tab=operators",
        label: "All UK Train Operators",
        description: "Compare every National Rail operator's live punctuality and cancellations.",
      },
      {
        href: "/stats",
        label: "Network Crowding & Stats",
        description: "Explore operator crowding coverage and busiest trains right now.",
      },
      {
        href: "/delay-repay",
        label: "Operator Delay Repay Thresholds",
        description: "Full table of 15m, 30m, and 60m compensation portals.",
      },
    ],
  },
];

export function getGuideBySlug(slug: string): RailGuide | undefined {
  return RAIL_GUIDES.find((g) => g.slug === slug);
}
