wget http://mirror.ctan.org/systems/texlive/tlnet/update-tlmgr-latest.sh
chmod +x update-tlmgr-latest.sh
./update-tlmgr-latest.sh -- --update
tlmgr install vntex
tlmgr install enumitem
tlmgr install setspace
tlmgr install pgf
tlmgr install booktabs
/sbin/my_init