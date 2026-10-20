// QR code for QR_URL, generated with segno (error correction M, version 3).
// Kept as rows of modules, so the plugin needs no QR library or network access.
// The short URL redirects to the README's mounting instructions.
export const QR_URL = "https://nicholas.dev/deckyssh";

const QR_ROWS = [
  "#######   ## ## ##    #######",
  "#     # ##### # ####  #     #",
  "# ### #      ## #     # ### #",
  "# ### # ### #### #  # # ### #",
  "# ### # # #  # #####  # ### #",
  "#     #  # ##   # # # #     #",
  "####### # # # # # # # #######",
  "        ##   #     ##        ",
  " # #### #      ###  ### ## # ",
  "#  #   ##### ### ###   ##### ",
  "  ## ####     ## ##  #### #  ",
  "     #   ####   ###     ##  #",
  "## # ####  #  #     ###  # # ",
  " # # # #   ##  # ##   # # # #",
  "  ##  ## # # ##   ##  ## #  #",
  "  # #  ### ###    ## ## ###  ",
  "    # ## ### #######   # #  #",
  "#  # #       #  # ###   ##   ",
  "## ###### ## # #   #      # #",
  "## ##      # #      ####  ## ",
  "## ## #####  ### #  ##### #  ",
  "        ## # # #  # #   ###  ",
  "#######  ## # ####### # # ## ",
  "#     # #   #   #####   ## # ",
  "# ### # #   # ###########  ##",
  "# ### # # # #   ###    #  ## ",
  "# ### #    # #  #   ## ######",
  "#     # ###    #  #   # # # #",
  "#######  #  # #    ## ###    ",
];

export const QR_MODULES = QR_ROWS.length;

// One horizontal stroke of width 1 through the middle of each run of dark modules.
export const QR_PATH = QR_ROWS.flatMap((row, y) =>
  [...row.matchAll(/#+/g)].map((run) => `M${run.index} ${y + 0.5}h${run[0].length}`),
).join("");
