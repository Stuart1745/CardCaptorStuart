// What a content warning is made of; shared by the server's lookup and the page that shows it.

export interface ContentWarning {
  id: string;
  label: string;
  /** Names of the cards that carry it */
  cards: string[];
}

export interface ContentNotes {
  /** False when the set's art hasn't been checked, so an empty list means nothing */
  checked: boolean;
  /** Most serious topics first */
  warnings: ContentWarning[];
}
