import {
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
  useQueryStates,
} from "nuqs";

const SORT_KEYS = ["stars", "newest", "models"] as const;
const OWNER_KEYS = ["all", "pinned", "mine"] as const;
const VISIBILITY_KEYS = ["all", "public", "private"] as const;

/** The list's state lives in the URL, so a view can be shared and Back restores it. */
export const useCatalogParams = () =>
  useQueryStates({
    feature: parseAsString,
    search: parseAsString.withDefault(""),
    sort: parseAsStringLiteral(SORT_KEYS).withDefault("stars"),
    owner: parseAsStringLiteral(OWNER_KEYS).withDefault("all"),
    visibility: parseAsStringLiteral(VISIBILITY_KEYS).withDefault("all"),
    offset: parseAsInteger.withDefault(0),
    map: parseAsBoolean.withDefault(false),
  });
