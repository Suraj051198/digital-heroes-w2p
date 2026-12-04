/** Static mirror of the seeded divisions, for the home hub before the DB is wired. */
export const DIVISIONS = [
  { slug: "labels-stickers", name: "Labels & Stickers", tagline: "Any size, any shape, from 10 pieces", code: "01" },
  { slug: "race-numbers", name: "Race & Event Numbers", tagline: "Personalised bibs from your entry CSV", code: "02" },
  { slug: "mtb-boards", name: "MTB Boards", tagline: "Tough number boards for every rider", code: "03" },
  { slug: "stamps", name: "Stamps", tagline: "Self-inking stamps, crisp every time", code: "04" },
  { slug: "trophies", name: "Trophies", tagline: "Engraved acrylic awards", code: "05" },
  { slug: "laser-cut", name: "Laser-Cut Work", tagline: "Signs and shapes cut to the millimetre", code: "06" },
] as const;
