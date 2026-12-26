# Architecture Decision Record 1: Show One License Category for Mixed Licenses

Date: 26/12/2026

# Context

A dataset combines labels and imagery. A prediction combines its result, imagery and model. Each part can have its own license, for example ODbL labels on CC BY-NC imagery. Users need one answer on what they may do with the whole.

## Decision Drivers

- Users understand the answer without legal knowledge.
- The categories and conditions come from published sources.
- ODbL and the Creative Commons licenses are covered.

## Considered Options

- [Joinup Licensing Assistant](https://interoperable-europe.ec.europa.eu/collection/eupl/solution/joinup-licensing-assistant/jla-find-and-compare-software-licenses) (European Commission): states what each license allows and requires. Covers ODbL, CC0, CC BY, CC BY-SA, CC BY-NC-SA, MIT, Apache 2.0 and AGPL. Lacks CC BY-NC.
- [Data Provenance Initiative](https://arxiv.org/abs/2310.16787): groups dataset licenses by permitted use, attribution and share-alike, and takes the strictest when a dataset has several. Its [license table](https://github.com/Data-Provenance-Initiative/Data-Provenance-Collection/blob/main/constants/license_classes.json) lacks ODbL and AGPL.
- [choosealicense.com](https://choosealicense.com/appendix/) (GitHub): covers ODbL. Lacks every non-commercial license.

# Decision

The dataset and prediction pages show one category. Opening it lists each part's license with its conditions and a link to its text.

| Category               | Shown when                                                 |
| ---------------------- | ---------------------------------------------------------- |
| Non-commercial         | A license forbids commercial use                           |
| Could not be loaded    | A license lookup fails                                     |
| Unspecified            | A license is missing                                       |
| Custom license         | A license isn't in fAIr's list, such as the DINOv3 License |
| Commercial use allowed | Every license is in fAIr's list and allows commercial use  |

- A mix gets the first category in the table that any of its licenses has. Taking the strictest follows the Data Provenance Initiative. The places of the three middle categories are fAIr's own choice.
- Three conditions are shown: credit, share alike and non-commercial. They follow the Joinup Licensing Assistant. CC BY-NC follows [its deed](https://creativecommons.org/licenses/by-nc/4.0/deed.en) and public domain imagery follows the Data Provenance Initiative. Other conditions, such as stating changes or disclosing source, are in the linked license text.
- A license outside the list is non-commercial when its identifier contains NC or non-commercial, or its link contains `/by-nc`.

# Status

Accepted.

# Consequences

- The category is a summary and isn't legal advice. Each part keeps its own license.
- A prediction from a DINOv3 model never shows Commercial use allowed. Whether the DINOv3 License covers a model's results is unresolved.
- A new license needs an entry in `LICENSE_TERMS` in `frontend/src/features/dataset-catalog/utils/licenses.ts`.
