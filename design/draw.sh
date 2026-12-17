#!/bin/bash
cd ~/douyin-vi && . .venv/bin/activate
OUT=~/projects/bau-cua/design/raw
STYLE="Vietnamese bau cua ca cop dice game icons, traditional Dong Ho folk woodblock print style, bold dark outlines, warm red, yellow, green and blue flat colors, simple and iconic, flat pure white background, each object centered in its own quadrant of a 2x2 layout, no borders, no grid lines, no text, no frames"
[ -f $OUT/sheet1.png ] || python gen_image.py "2x2 sheet: top-left a calabash gourd (bau), top-right a red crab (cua), bottom-left an orange shrimp (tom), bottom-right a carp fish (ca). $STYLE" $OUT/sheet1.png
[ -f $OUT/sheet2.png ] || python gen_image.py "2x2 sheet: top-left a proud rooster (ga), top-right a spotted deer with antlers (nai), bottom-left a lotus flower, bottom-right a golden coin with square hole. $STYLE" $OUT/sheet2.png
ls -la $OUT
