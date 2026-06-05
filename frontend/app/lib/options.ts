// Controlled vocabularies and constraints for the application form. The goal is
// to give each field its NATURAL type at entry — a number for ABV, an authorized
// fill for net contents, a country from a list — so the application side is
// unambiguous and the downstream matcher only has to absorb messy *label* reads.
//
// Where a list could legitimately be incomplete (a real product class we didn't
// enumerate), the field is a select WITH an "Other…" escape, never a hard cage.

// TTB class/type designations, by beverage type — alphabetized. These are class/type
// designations (what the product IS), NOT appellations or regions of origin. Geographic
// semi-generics (Champagne, Port, Sherry) and regional labels are deliberately excluded —
// an appellation is a separate label element; the proper classes are listed instead
// (Sparkling Wine, Dessert Wine). "Japanese whisky" is likewise omitted — it isn't a TTB
// standard of identity (it's labeled "Whisky" + country of origin). Not exhaustive;
// "Other…" is always available for anything not listed.
export const CLASS_TYPES: Record<string, string[]> = {
  distilled_spirits: [
    "Aged Rum",
    "Amaretto",
    "Blended Scotch Whisky",
    "Bourbon Whiskey",
    "Brandy",
    "Canadian Whisky",
    "Cognac",
    "Gin",
    "Irish Whiskey",
    "Kentucky Straight Bourbon Whiskey",
    "Liqueur",
    "London Dry Gin",
    "Mezcal",
    "Rum",
    "Rye Whiskey",
    "Single Malt Scotch Whisky",
    "Spiced Rum",
    "Straight Bourbon Whiskey",
    "Straight Rye Whiskey",
    "Tennessee Whiskey",
    "Tequila",
    "Tequila Añejo",
    "Tequila Blanco",
    "Tequila Reposado",
    "Vodka",
    "Whisky",
    "White Rum",
  ],
  wine: [
    "Cabernet Sauvignon",
    "Chardonnay",
    "Dessert Wine",
    "Garnacha",
    "Malbec",
    "Merlot",
    "Pinot Grigio",
    "Pinot Noir",
    "Red Wine",
    "Riesling",
    "Rosé Wine",
    "Sauvignon Blanc",
    "Sparkling Wine",
    "Syrah",
    "White Wine",
    "Zinfandel",
  ],
  beer: [
    "Ale",
    "Amber Ale",
    "Hefeweizen",
    "India Pale Ale",
    "Lager",
    "Malt Beverage",
    "Pale Ale",
    "Pilsner",
    "Porter",
    "Sour Ale",
    "Stout",
    "Wheat Beer",
  ],
};

// Full country list (alphabetical). Rendered as a typeahead — start typing to
// filter — rather than a scroll-the-world select. Free text is still accepted
// (the matcher canonicalizes "MX"/"Product of Mexico" etc.), so label-specific
// origins like "Scotland" can be entered even though they aren't sovereign states.
export const COUNTRIES = [
  "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua and Barbuda", "Argentina",
  "Armenia", "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados",
  "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana",
  "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cambodia", "Cameroon", "Canada",
  "Cape Verde", "Central African Republic", "Chad", "Chile", "China", "Colombia", "Comoros", "Congo",
  "Costa Rica", "Croatia", "Cuba", "Cyprus", "Czech Republic", "Democratic Republic of the Congo",
  "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt", "El Salvador",
  "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Fiji", "Finland", "France",
  "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea",
  "Guinea-Bissau", "Guyana", "Haiti", "Honduras", "Hungary", "Iceland", "India", "Indonesia", "Iran",
  "Iraq", "Ireland", "Israel", "Italy", "Ivory Coast", "Jamaica", "Japan", "Jordan", "Kazakhstan",
  "Kenya", "Kiribati", "Kosovo", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho",
  "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Madagascar", "Malawi", "Malaysia",
  "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania", "Mauritius", "Mexico", "Micronesia",
  "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar", "Namibia", "Nauru",
  "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Korea",
  "North Macedonia", "Norway", "Oman", "Pakistan", "Palau", "Panama", "Papua New Guinea", "Paraguay",
  "Peru", "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia", "Rwanda",
  "Saint Kitts and Nevis", "Saint Lucia", "Saint Vincent and the Grenadines", "Samoa", "San Marino",
  "Sao Tome and Principe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone",
  "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea",
  "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria", "Taiwan",
  "Tajikistan", "Tanzania", "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad and Tobago",
  "Tunisia", "Turkey", "Turkmenistan", "Tuvalu", "Uganda", "Ukraine", "United Arab Emirates",
  "United Kingdom", "United States", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City", "Venezuela",
  "Vietnam", "Yemen", "Zambia", "Zimbabwe",
];

// Authorized standards of fill (27 CFR 5.203 spirits / 4.72 wine). These are the
// container sizes a product may legally be bottled in — so net contents is a
// PICK, not a free number. Malt beverages (beer) are exempt, so that field stays
// free entry. Lists reflect the common authorized metric sizes (incl. the sizes
// TTB added in its 2020 amendments); "Other…" covers any we didn't list.
export const STANDARDS_OF_FILL: Record<string, string[] | null> = {
  distilled_spirits: ["50 mL", "100 mL", "200 mL", "375 mL", "500 mL", "700 mL", "750 mL", "900 mL", "1 L", "1.75 L"],
  wine: ["50 mL", "100 mL", "187 mL", "200 mL", "250 mL", "355 mL", "375 mL", "500 mL", "750 mL", "1 L", "1.5 L", "3 L"],
  beer: null, // exempt from standards of fill — free entry (e.g. "12 FL OZ", "355 mL")
};

// Common malt-beverage fills, offered only as typeahead suggestions (beer is free entry).
export const BEER_FILLS = ["12 FL OZ", "16 FL OZ", "19.2 FL OZ", "22 FL OZ", "330 mL", "355 mL", "500 mL", "750 mL"];

// Plausible ABV window per beverage type. Outside this is a soft "double-check"
// hint, not a block; the only hard rule is 0 < ABV ≤ 100 (see requirements.ts).
export const ABV_RANGE: Record<string, { min: number; max: number; typical: string }> = {
  distilled_spirits: { min: 15, max: 95, typical: "usually ~40%" },
  wine: { min: 5, max: 24, typical: "usually 11–15%" },
  beer: { min: 0.5, max: 20, typical: "usually 4–8%" },
};

export function classTypesFor(beverageType?: string): string[] {
  return CLASS_TYPES[beverageType || "distilled_spirits"] || CLASS_TYPES.distilled_spirits;
}

// The authorized fill list for a beverage type, or null when the field is free
// entry (beer). Callers render a select-with-Other when non-null.
export function fillsFor(beverageType?: string): string[] | null {
  return STANDARDS_OF_FILL[beverageType || "distilled_spirits"] ?? null;
}

export function abvRangeFor(beverageType?: string) {
  return ABV_RANGE[beverageType || "distilled_spirits"] || ABV_RANGE.distilled_spirits;
}
