@echo off
setx /M PATH "C:\NodeOtro;%PATH%" > C:\Resultados\12-paso5-path.txt 2>&1
set "PATH=C:\NodeOtro;%PATH%"
echo where node: >> C:\Resultados\12-paso5-path.txt
where node >> C:\Resultados\12-paso5-path.txt 2>&1
node -v >> C:\Resultados\12-paso5-path.txt 2>&1
start "" "%USERPROFILE%\Downloads\Norexos-Setup-0.1.1-prueba.exe" /D=C:\Mi Tienda\Norexos POS
