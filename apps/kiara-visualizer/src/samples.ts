import type { SchemaFieldInput } from "@kiara/index.js";
import type { AnyModel } from "./state.js";

export interface SampleDataset {
  readonly name: string;
  readonly fields: readonly SchemaFieldInput<AnyModel>[];
  readonly rows: readonly Record<string, unknown>[];
}

const sciFiLibrary: SampleDataset = {
  name: "Sci-Fi Library",
  fields: [
    { name: "genre", kind: "enum", enumValues: ["Dystopia", "Space Opera", "Cyberpunk", "Hard SF"] },
    { name: "author", kind: "text" },
    { name: "year", kind: "number" },
    { name: "title", kind: "text" },
    { name: "themes", kind: "text", secondaryType: "commaSeparatedStrings" },
  ],
  rows: [
    { genre: "Dystopia", author: "Aldous Huxley", year: 1932, title: "Brave New World", themes: "utopia,control" },
    { genre: "Dystopia", author: "Aldous Huxley", year: 1939, title: "After Many a Summer", themes: "immortality,satire" },
    { genre: "Dystopia", author: "George Orwell", year: 1949, title: "Nineteen Eighty-Four", themes: "surveillance,totalitarianism" },
    { genre: "Dystopia", author: "George Orwell", year: 1934, title: "Burmese Days", themes: "colonialism,satire" },
    { genre: "Space Opera", author: "Frank Herbert", year: 1965, title: "Dune", themes: "politics,ecology" },
    { genre: "Space Opera", author: "Frank Herbert", year: 1976, title: "Children of Dune", themes: "politics,religion" },
    { genre: "Space Opera", author: "Ursula K. Le Guin", year: 1969, title: "The Left Hand of Darkness", themes: "gender,diplomacy" },
    { genre: "Space Opera", author: "Ursula K. Le Guin", year: 1972, title: "The Word for World Is Forest", themes: "ecology,colonialism" },
    { genre: "Cyberpunk", author: "William Gibson", year: 1984, title: "Neuromancer", themes: "AI,hacking" },
    { genre: "Cyberpunk", author: "William Gibson", year: 1986, title: "Count Zero", themes: "AI,art" },
    { genre: "Cyberpunk", author: "Pat Cadigan", year: 1991, title: "Synners", themes: "virtual reality,hacking" },
    { genre: "Cyberpunk", author: "Pat Cadigan", year: 1987, title: "Mindplayers", themes: "virtual reality,mind" },
    { genre: "Hard SF", author: "Andy Weir", year: 2011, title: "The Martian", themes: "survival,mars" },
    { genre: "Hard SF", author: "Andy Weir", year: 2017, title: "Artemis", themes: "moon,heist" },
    { genre: "Hard SF", author: "Kim Stanley Robinson", year: 1992, title: "Red Mars", themes: "mars,colonization" },
    { genre: "Hard SF", author: "Kim Stanley Robinson", year: 1993, title: "Green Mars", themes: "mars,revolution" },
  ],
};

const missionLog: SampleDataset = {
  name: "Mission Log",
  fields: [
    { name: "agency", kind: "enum", enumValues: ["NASA", "ESA", "JAXA", "SpaceX"] },
    { name: "decade", kind: "number" },
    { name: "mission", kind: "text" },
    { name: "crew", kind: "text", secondaryType: "commaSeparatedStrings" },
  ],
  rows: [
    { agency: "NASA", decade: 1960, mission: "Apollo 11", crew: "Armstrong,Aldrin,Collins" },
    { agency: "NASA", decade: 1960, mission: "Apollo 13", crew: "Lovell,Swinigert,Haise" },
    { agency: "NASA", decade: 1970, mission: "Skylab 1", crew: "Conrad,Kerwin,Weitz" },
    { agency: "NASA", decade: 1990, mission: "STS-31", crew: "Young,Shriver,Hawley" },
    { agency: "NASA", decade: 2010, mission: "Curiosity Landing", crew: "MAHLI,Mastcam" },
    { agency: "ESA", decade: 2000, mission: "Rosetta", crew: "Philae lander" },
    { agency: "ESA", decade: 2010, mission: "Gaia", crew: "uncrewed" },
    { agency: "ESA", decade: 2020, mission: "JUICE", crew: "uncrewed" },
    { agency: "JAXA", decade: 2000, mission: "Hayabusa", crew: "uncrewed" },
    { agency: "JAXA", decade: 2010, mission: "Hayabusa 2", crew: "uncrewed,MINERVA-II" },
    { agency: "JAXA", decade: 2020, mission: "SLIM", crew: "uncrewed" },
    { agency: "SpaceX", decade: 2010, mission: "Demo-2", crew: "Behnken,Hurley" },
    { agency: "SpaceX", decade: 2020, mission: "Inspiration4", crew: "Isaacman,Proctor,Sembroski,Arceneaux" },
    { agency: "SpaceX", decade: 2020, mission: "Axiom-1", crew: "Connor,López-Alegría,Villars,Stibbe" },
  ],
};

const worldFacts: SampleDataset = {
  name: "World Facts",
  fields: [
    { name: "continent", kind: "enum", enumValues: ["Africa", "Asia", "Europe", "North America", "South America", "Oceania"] },
    { name: "country", kind: "text" },
    { name: "city", kind: "text" },
    { name: "population", kind: "number" },
  ],
  rows: [
    { continent: "Africa", country: "Egypt", city: "Cairo", population: 9500000 },
    { continent: "Africa", country: "Egypt", city: "Alexandria", population: 5200000 },
    { continent: "Africa", country: "Kenya", city: "Nairobi", population: 4400000 },
    { continent: "Asia", country: "Japan", city: "Tokyo", population: 13900000 },
    { continent: "Asia", country: "Japan", city: "Osaka", population: 2700000 },
    { continent: "Asia", country: "India", city: "Mumbai", population: 20400000 },
    { continent: "Asia", country: "India", city: "Chennai", population: 11000000 },
    { continent: "Europe", country: "France", city: "Paris", population: 2100000 },
    { continent: "Europe", country: "France", city: "Lyon", population: 520000 },
    { continent: "Europe", country: "Spain", city: "Madrid", population: 3300000 },
    { continent: "North America", country: "USA", city: "New York", population: 8400000 },
    { continent: "North America", country: "USA", city: "Chicago", population: 2700000 },
    { continent: "South America", country: "Brazil", city: "Sao Paulo", population: 12300000 },
    { continent: "South America", country: "Brazil", city: "Rio de Janeiro", population: 6700000 },
    { continent: "Oceania", country: "Australia", city: "Sydney", population: 5300000 },
  ],
};

export const sampleDatasets: readonly SampleDataset[] = [sciFiLibrary, missionLog, worldFacts];