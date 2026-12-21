export const games = [
  {
    name: "Valorant",
    clubs: [
      "Daybreak",
      "Lantern",
      "Boreal",
      "Meridian",
      "Common Ground",
      "Night Watch",
      "High Water",
    ],
    practice: [
      "Ascent and Haven",
      "Bind defense",
      "Split and Lotus",
      "Pistol rounds into a full map",
    ],
  },
  {
    name: "Counter-Strike 2",
    clubs: [
      "Foundry",
      "Copperline",
      "Grey Harbor",
      "Vanguard Red",
      "Sundial",
      "Breakwater",
      "Ironwood",
    ],
    practice: ["Mirage and Nuke", "Inferno executes", "Ancient and Dust II", "Anubis retakes"],
  },
  {
    name: "League of Legends",
    clubs: [
      "Pinecrest",
      "Foxglove",
      "Kingfisher",
      "Cobalt Union",
      "Riverbend",
      "Salt Lake",
      "Twin Oaks",
    ],
    practice: [
      "Fearless draft",
      "Blue side first",
      "Mid-game objective setups",
      "Red side first",
    ],
  },
  {
    name: "Dota 2",
    clubs: [
      "Westhaven",
      "Port Authority",
      "White Pine",
      "Gale Force",
      "Rose City",
      "Cathedral",
      "Last Light",
    ],
    practice: ["Captain’s Mode", "Dire first", "Laning into a full game", "Radiant first"],
  },
  {
    name: "Overwatch 2",
    clubs: [
      "Beacon",
      "Kingsway",
      "Roundhouse",
      "Empress",
      "Downtown",
      "Fire Tower",
      "Alpine Club",
    ],
    practice: ["Control and Push", "King’s Row attack", "Escort map pool", "Lijiang and Midtown"],
  },
  {
    name: "Deadlock",
    clubs: [
      "Parallax",
      "Redwood",
      "Nightingale",
      "Deep South",
      "Sixth Street",
      "West End",
      "Transit Club",
    ],
    practice: ["Lane swaps", "Rotations after laning", "Full draft", "Objective fights"],
  },
];

export const people = {
  avery: [
    "Avery Chen",
    "Operations lead. I coordinate practices for six lineups and handle server bookings.",
  ],
  blair: [
    "Blair Reed",
    "Scrim coordinator. Happy to host on East or Central and share replay codes.",
  ],
  jade: ["Jade Park", "Daybreak manager. Ask me about the weekend block or roster changes."],
  ren: ["Ren Torres", "Daybreak coach. I handle map prep and review after the second game."],
  kit: ["Kit Brooks", "Flex player for Daybreak. Available after class on weekdays."],
  skye: ["Skye Bell", "Substitute. I can cover short notice on Tuesdays and Thursdays."],
  scout: ["Scout Kim", "Looking for a new team. Open to tryouts."],
};

const first = [
  "Mira",
  "Rowan",
  "Evan",
  "Nina",
  "Ari",
  "Max",
  "Tess",
  "Kai",
  "Nico",
  "Iris",
  "Mika",
  "Jo",
  "Drew",
  "Finn",
  "Lena",
  "Sasha",
  "Luca",
  "Pax",
  "Zoe",
  "Theo",
  "Yuna",
  "Amir",
  "Elise",
];
const last = [
  "Price",
  "Zhang",
  "Costa",
  "Patel",
  "Rivera",
  "Okafor",
  "Tan",
  "Hughes",
  "Khan",
  "Miller",
  "Park",
  "Wong",
  "Jones",
  "Diaz",
  "Tran",
  "Chen",
  "Shah",
  "Nguyen",
  "Brooks",
  "Cruz",
  "Moore",
  "Ito",
  "Shin",
];

export function roster(game, club, size) {
  const roles = ["admin", ...Array(size).fill("player")];
  if (club <= 1) roles.push("coach", "sub");
  if (club === 0) roles.push("manager");

  return roles.map((role, i) => {
    let handle;
    if (role === "admin" && club === 1) handle = "blair";
    if (club === 0) {
      if (role === (game ? "manager" : "admin")) handle = "avery";
      if (!game) {
        if (i === 1) handle = "kit";
        if (role === "manager") handle = "jade";
        if (role === "coach") handle = "ren";
        if (role === "sub") handle = "skye";
      }
    }
    if (handle) return { role, handle, name: people[handle][0], bio: people[handle][1] };

    const n = (game * 7 + club) * 10 + i;
    const given = first[n % first.length];
    const family = last[(Math.floor(n / first.length) + 3 * n) % last.length];
    return {
      role,
      handle: (given + "." + family).toLowerCase(),
      name: given + " " + family,
      bio: games[game].clubs[club] + " · " + games[game].name + " · " + role,
    };
  });
}
