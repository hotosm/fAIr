import { type KeyboardEvent, useId, useRef, useState } from "react";
import { CloseIcon, SearchIcon } from "@/components/ui/icons";
import {
  type OwnerFilter,
  useHashtags,
} from "@/features/dataset-catalog/api/catalog";
import type { CatalogKind } from "@/features/dataset-catalog/types";
import {
  hashtagsIn,
  kindNoun,
  withoutHashtags,
} from "@/features/dataset-catalog/utils/entries";
import { cn } from "@/utils";

const MAX_SUGGESTIONS = 6;

// The words of a draft that search names, without its hashtags or a lone "#".
const nameIn = (draft: string) =>
  withoutHashtags(draft.replace(/#(?=\s|$)/g, ""));

// An exact hashtag comes first, then the ones that start with the word.
const closeness = (tag: string, word: string) =>
  Number(tag === `#${word}`) + Number(tag.startsWith(`#${word}`));

type CatalogSearchProps = {
  kind: CatalogKind;
  search: string;
  feature: string | null;
  ownerFilter: OwnerFilter;
  onChange: (search: string) => void;
};

/** Names search while typing; a hashtag searches once it is entered, and shows as a pill. */
export const CatalogSearch = ({
  kind,
  search,
  feature,
  ownerFilter,
  onChange,
}: CatalogSearchProps) => {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const tags = hashtagsIn(search);
  const name = withoutHashtags(search);
  const [draft, setDraft] = useState(name);
  const [isOpen, setIsOpen] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  // The URL wins over a draft that no longer matches it, as after Back.
  const value = nameIn(draft) === name ? draft : name;

  const { data: known = [] } = useHashtags(
    kind,
    tags.join(" "),
    feature,
    ownerFilter,
    isOpen,
  );
  const lastWord = /\S*$/.exec(value)![0].toLowerCase();
  const word = lastWord.replace(/^#/, "");
  const matches = known
    .filter(({ tag }) => !tags.includes(tag) && tag.includes(word))
    .sort((a, b) => closeness(b.tag, word) - closeness(a.tag, word))
    .slice(0, MAX_SUGGESTIONS);
  const isExact = matches[0]?.tag === `#${word}`;
  const isStart = word && matches[0]?.tag.startsWith(lastWord);
  const active = picked ?? (isExact || isStart ? 0 : -1);
  const showsMatches = isOpen && matches.length > 0;

  const update = (nextTags: string[], nextDraft: string) => {
    setDraft(nextDraft);
    setPicked(null);
    onChange(
      [...new Set(nextTags), nameIn(nextDraft)].filter(Boolean).join(" "),
    );
  };
  const addTag = (tag: string) =>
    update([...tags, tag], value.replace(/\S*$/, ""));

  const onKeyDown = (event: KeyboardEvent) => {
    // This Enter confirms a word in an input method, as for Japanese.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      setIsOpen(false);
      if (showsMatches && matches[active]) addTag(matches[active].tag);
      else update([...tags, ...hashtagsIn(value)], nameIn(value));
    } else if (event.key === "Backspace" && !value) {
      update(tags.slice(0, -1), "");
    } else if (event.key === "Escape" && showsMatches) {
      event.preventDefault();
      setIsOpen(false);
    } else if (event.key === "ArrowDown" && !isOpen) {
      event.preventDefault();
      setIsOpen(true);
    } else if (
      showsMatches &&
      (event.key === "ArrowDown" || event.key === "ArrowUp")
    ) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setPicked(Math.min(Math.max(active + step, 0), matches.length - 1));
    }
  };

  return (
    <div className="relative w-full md:w-auto md:min-w-[280px] md:flex-1 lg:w-[340px] lg:flex-none">
      <div
        // The icon and the gaps between the pills focus the input too.
        onMouseDown={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          inputRef.current?.focus();
        }}
        className="flex min-h-11 cursor-text flex-wrap items-center gap-x-2 gap-y-1.5 [@media(pointer:coarse)]:gap-y-[22px] rounded-lg border border-gray-border bg-white px-3 py-1.5 focus-within:border-grey"
      >
        <SearchIcon
          aria-hidden
          className="pointer-events-none size-4 shrink-0 text-grey"
        />
        {tags.map((tag) => (
          <span
            key={tag}
            title={tag}
            className="flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full border border-gray-border py-0.5 pl-2.5 pr-2 text-xs text-dark"
          >
            <span className="truncate">{tag}</span>
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              onClick={() => {
                update(
                  tags.filter((other) => other !== tag),
                  value,
                );
                // On a phone, the focus would open the keyboard.
                if (window.matchMedia("(pointer: coarse)").matches) return;
                inputRef.current?.focus();
                setIsOpen(false);
              }}
              className="relative shrink-0 text-grey after:absolute after:-inset-2 [@media(pointer:coarse)]:after:-inset-4 hover:text-dark"
            >
              <CloseIcon aria-hidden className="size-3" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          enterKeyHint="search"
          role="combobox"
          aria-label={`Search ${kindNoun(kind, 2)}`}
          aria-autocomplete="list"
          aria-expanded={showsMatches}
          aria-controls={listId}
          aria-activedescendant={
            showsMatches && active >= 0 ? `${listId}-${active}` : undefined
          }
          value={value}
          onChange={(event) => {
            setIsOpen(true);
            update(tags, event.target.value);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setIsOpen(true)}
          onClick={() => setIsOpen(true)}
          onBlur={() => setIsOpen(false)}
          placeholder={
            tags.length > 0
              ? "Name or #tag"
              : kind === "training"
                ? "Name, #hashtag or STAC ID"
                : "Name or #hashtag"
          }
          className="h-7 min-w-[96px] flex-1 bg-transparent text-sm text-dark outline-none placeholder:text-grey"
        />
      </div>
      {showsMatches && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Hashtags"
          className="absolute inset-x-0 top-full z-30 mt-1.5 flex flex-col gap-1 rounded-md border border-gray-border bg-white p-2 shadow-lg"
        >
          {matches.map(({ tag, count }, index) => (
            <li
              key={tag}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              // Keeps the focus in the input, whose blur closes the list.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setIsOpen(false);
                addTag(tag);
              }}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-2 text-sm text-dark hover:bg-gray-100",
                index === active && "bg-gray-100",
              )}
            >
              <span className="truncate">{tag}</span>
              <span className="text-grey">{count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
