# Technical roadmap · 技术路线图

**[roadmap.pdf](roadmap.pdf)** — *ClinicalCraft: A Technical Roadmap From Verified Infrastructure
to Validated Embodied Clinical Simulation*, version 1.0 (November 2026), typeset in the IEEE journal
layout (IEEEtran). It covers ClinicalCraft and its first content pack, SurgeryCraft, from
December 2026 to December 2028.

| section | what it holds |
|---|---|
| III. Baseline | the architecture, the one gated path to a clinical effect (Eq. 1), the system re-measured on its baseline commit (Table I) and every subsystem graded on an evidence ladder (Fig. 2, Table II) |
| IV. Invariants | the seven properties every change must keep (purity, grounding, one path, state over speech, controls apart from competence, bilingual parity, evidence-gated claims) |
| V. Work packages | WP1 model competence · WP2 grounding and language · WP3 world and embodiment · WP4 characters and teams · WP5 physiology and the operative field · WP6 content governance · WP7 platform hardening · WP8 educational validation, interoperability and access |
| VI. Schedule and gates | the Gantt chart (Fig. 3), the dependencies across gates (Fig. 4) and the exit criteria of G1 *Measured* (Mar. 2027), G2 *Pilot-ready* (Sep. 2027), G3 *Fidelity and autonomy* (Jun. 2028) and G4 *Validated for formative use* (Dec. 2028) (Table III) |
| VII. Measurement protocol | how any model or learner result is produced and reported: preregistration, frozen suites, controls first, budgets, audits, Wilson intervals, the non-inferiority rule for model-driven colleagues |
| VIII. Risks | the risk register (Table IV) and the security, clinical-safety, licensing and regulatory discussion |
| Appendices | the commands that reproduce every baseline number; technical names against learner-facing terms in both languages |

## Baseline

ClinicalCraft `9ac803a` and SurgeryCraft `bdb8def`. The numbers of Table I were re-measured on
2026-11-29 (a shared 4-CPU Linux container, Node.js 22): 279 test files / 4,084 tests pass; the
embodied benchmark's controls score 138 / 138 and 132 / 132 runs with 0 / 990 and 0 / 630 accepted
spatial violations; the grounding benchmark's held-out split scores 743 / 843 (88.1 %), its router
37 / 68; both built-in team scenarios pass. Figures marked as recorded in the repository (case
verification, the operative suite, Case 126's team scenarios, the reference demonstration) come from
the documents they cite and were not re-run. No live-model run exists yet.

## Build

```bash
make            # roadmap.pdf (latexmk + BibTeX)
make clean      # remove build files
```

Needs TeX Live with IEEEtran (`texlive-publishers`), TikZ and pgfgantt (`texlive-pictures`,
`texlive-latex-extra`), `latexmk`, and CJK with the gbsn font for the Chinese terms of Appendix B
(`latex-cjk-common`, `latex-cjk-chinese-arphic-gbsn00lp`). The figures are TikZ sources in
[`figures/`](figures/); the bibliography is [`references.bib`](references.bib).

## Keeping it true

- **Re-measure, never edit, a number.** A baseline figure changes only with the commands of
  Appendix A re-run, and with its date.
- **Gates move; criteria do not.** A criterion that fails holds its gate, or is descoped by a dated
  decision written into Section VI — never relabelled as met.
- **References are verified.** A DOI is added only after resolving it (Crossref, the publisher),
  as for case content ([CASE_AUTHORING.md §9.4](../CASE_AUTHORING.md#94-teaching-design)).
- **Code and contract documents stay authoritative.** If the roadmap and
  [EMBODIED.md](../EMBODIED.md) §14 disagree about the state of a subsystem, the status table
  wins and the roadmap is corrected.
- Commit the regenerated `roadmap.pdf` with any change to its sources.

## 中文摘要

本文以 IEEE 期刊论文格式给出 ClinicalCraft（含 SurgeryCraft 内容包）2026 年 12 月至 2028 年 12 月的技术路线图。基线为提交
`9ac803a`：4,084 项测试全部通过；具身智能体基准测试的两个对照均为 100%，空间与授权审计零违规；事实依据基准留出集为
88.1%，其中话语路由仅 54.4%。但目前尚无真实大模型的测评记录，没有任何病例经执业医师审核，也没有任何子系统达到生产就绪。
路线图提出七条架构不变量、八个工作包和四个里程碑关口（G1 可测量、G2 可试点、G3 保真与自主、G4 形成性使用的效度证据），
每个关口都有可量化、可由命令检验的退出标准。关键路径在人——临床审核专家、独立安全评估、伦理审批与学员——而不在代码。
