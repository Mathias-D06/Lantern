# Third-party notices

What Lantern contains that others made, besides its npm and Cargo packages (their licences are in the packages themselves).

## Constellation lines and stars

`app/src/graph/figures.ts`, made by `tools/make_figures.py` from d3-celestial 0.7.35 (https://github.com/ofrohn/d3-celestial).
The line patterns follow the charts the International Astronomical Union made with Sky & Telescope (patterns by Alan MacRobert, charts by
Roger Sinnott and Rick Fienberg), CC BY 3.0, https://creativecommons.org/licenses/by/3.0/.
Changed: Serpens split into its two halves, projected flat, scaled and packed.

> Copyright (c) 2015, Olaf Frohn
> All rights reserved.
>
> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
>
> 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
>
> 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Chinese star figures

`app/src/graph/figures-cn.ts`, made by the same script from Stellarium's Chinese sky culture (Karrie Berglund, Sun Shuwei and the Stellarium
team; https://github.com/Stellarium/stellarium), by way of d3-celestial 0.7.35.
Licence: CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. **That file stays under this licence**, unlike the rest of Lantern.
Changed: figures that repeat a western one or have fewer than three stars left out; projected flat, scaled and packed.
