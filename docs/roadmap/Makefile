# Build the technical roadmap (IEEEtran journal layout).
# Needs TeX Live with IEEEtran (texlive-publishers), TikZ and pgfgantt
# (texlive-pictures, texlive-latex-extra) and CJK (latex-cjk-common with the
# gbsn font). `make` writes roadmap.pdf; `make clean` removes build files.
LATEXMK ?= latexmk

all: roadmap.pdf

roadmap.pdf: roadmap.tex references.bib $(wildcard figures/*.tex)
	$(LATEXMK) -pdf -interaction=nonstopmode -halt-on-error roadmap.tex

clean:
	$(LATEXMK) -c roadmap.tex
	rm -f roadmap.bbl roadmap.run.xml

.PHONY: all clean
