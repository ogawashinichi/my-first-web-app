    const minTime = new Date("1964-01-01").getTime();
    const maxTime = new Date("2025-12-31").getTime();
    
    let currentTime = minTime;
    let isPlaying = true; 
    let timer = null;
    let isDraggingTime = false;
    let hasDragged = false; 
    
    let animationFrameId = null;
    let needsMapUpdate = true;
    let needsChartUpdate = true;
    let needsCounterUpdate = true;
    let lastRenderedCount = -1; 
    
    let selectedWard = null;
    let clickedBuildingId = null;
    let hoveredBuildingId = null;
    let hoveredMapBuildingId = null; 
    let currentPopup = null;
    let currentPopupFeature = null;
    let hoverPopup = null; 
    
    let currentTourBuildings = [];
    let currentBuildingIndex = -1;
    let isTourPlaying = false;
    let tourTimer = null;
    let tourMode = null; 
    
    let lastMapUpdateTime = 0;
    let pendingMapUpdate = false;
    
    let is3DMode = true;

    let chartPadding = { top: 40, bottom: 40, left: 80, right: 30 }; 

    const geojson = {
        "type": "FeatureCollection",
        "features": featuresList.map(f => {
            const [lng, lat] = f.geometry.coordinates;
            const d = f.properties.poly_size;
            // 真上から見た時に正方形になるよう、緯度による歪みを補正
            const d_lat = d * Math.cos(lat * Math.PI / 180);
            return { ...f, "geometry": { "type": "Polygon", "coordinates": [[[lng-d, lat-d_lat], [lng+d, lat-d_lat], [lng+d, lat+d_lat], [lng-d, lat+d_lat], [lng-d, lat-d_lat]]] } };
        })
    };

    const isMobileInit = window.innerWidth <= 768;
    const defaultCenter = isMobileInit ? [139.764887, 35.643448] : [139.75, 35.68];
    const defaultZoom = isMobileInit ? 11.3 : 12;

    const map = new maplibregl.Map({
        container: 'map',
        style: {
            "version": 8,
            "sources": { "gsi": { "type": "raster", "tiles": ["https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png"], "tileSize": 256, "attribution": "<a href='https://maps.gsi.go.jp/development/ichiran.html' target='_blank'>国土地理院</a>" } },
            // 地図をカラーのまま表示 (saturationを戻し、opacityを0.4で半分の薄さに)
            "layers": [{ "id": "gsi", "type": "raster", "source": "gsi", "paint": { "raster-opacity": 0.4 } }]
        },
        center: defaultCenter,
        zoom: defaultZoom, 
        pitch: 60, 
        bearing: 0 
    });

    // コンパスとズームコントロールを分けて登録（ズームを凡例の上に配置するため）
    map.addControl(new maplibregl.NavigationControl({ showCompass: true, showZoom: false }), 'top-right');
    map.addControl(new maplibregl.NavigationControl({ showCompass: false, showZoom: true }), 'bottom-right');

    document.getElementById('btn-2d').addEventListener('click', (e) => {
        is3DMode = false;
        e.target.classList.add('active');
        document.getElementById('btn-3d').classList.remove('active');
        map.easeTo({ pitch: 0, bearing: 0 }); 
        
        // 2D表示時は高さを0にして平面の四角形として描画する
        if (map.getLayer('building-3d')) {
            map.setPaintProperty('building-3d', 'fill-extrusion-height', 0);
        }
        // 白い縁取り（アウトライン）レイヤーを表示する
        if (map.getLayer('building-2d-outline')) {
            map.setPaintProperty('building-2d-outline', 'line-opacity', 0.8);
        }
    });

    document.getElementById('btn-3d').addEventListener('click', (e) => {
        is3DMode = true;
        e.target.classList.add('active');
        document.getElementById('btn-2d').classList.remove('active');
        map.easeTo({ pitch: 60, bearing: 0 }); 
        
        // 3D表示時は高さを元に戻す
        if (map.getLayer('building-3d')) {
            map.setPaintProperty('building-3d', 'fill-extrusion-height', ['*', ['get', 'height'], 2]);
        }
        // 白い縁取り（アウトライン）レイヤーを非表示にする
        if (map.getLayer('building-2d-outline')) {
            map.setPaintProperty('building-2d-outline', 'line-opacity', 0);
        }
    });

    hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, anchor: 'bottom', offset: [0, -10] });

    const canvas = document.getElementById('building-chart');
    const ctx = canvas.getContext('2d');
    const wardListWrapper = document.getElementById('ward-list-wrapper');
    const wardList = document.getElementById('ward-list');
    const chartTooltip = document.getElementById('chart-tooltip');
    
    const tourPanelOverlay = document.getElementById('tour-part');
    const tourToggleTrigger = document.getElementById('tour-toggle-trigger');
    const navContainer = document.getElementById('building-nav');
    const navLabel = document.getElementById('nav-area-label');
    const navPlayText = document.getElementById('nav-play-text');
    const playIcon = document.getElementById('play-icon');
    const navText = document.getElementById('building-nav-text');
    const navCloseBtn = document.getElementById('nav-close');
    const navPrev = document.getElementById('nav-prev');
    const navNext = document.getElementById('nav-next');
    const allWardBtn = document.getElementById('all-ward-btn');

    const display = document.getElementById('dateDisplayMain');
    const toggleBtn = document.getElementById('toggleBtnMain');
    const mobileSlider = document.getElementById('mobile-time-slider');
    
    // --- コーチマーク（ステップ式）の実装 ---
    let currentStepIndex = -1;
    let helpDummyPopup = null;
    let preCoachTourState = { isOpen: false, isPlaying: false }; // コーチマーク開始前のツアー状態を記憶

    const tourOverlay = document.getElementById('coach-overlay');
    const mask = document.getElementById('coach-mask');
    const tooltip = document.getElementById('coach-tooltip');

    const coachSteps = [
        { 
            id: 'area-part',
            title: 'エリア別',
            textPC: 'エリアを絞ると、該当する地図上のビルと散布図内の点が強調されます',
            textSP: 'エリアを絞ると、該当する地図上のビルと散布図内の点が強調されます'
        },
        { 
            id: 'main-controls-row',
            title: '再生ボタン',
            textPC: '1964〜2025年に高層ビルが建っていく様子をアニメーションで見ることができます',
            textSP: '1964〜2025年に高層ビルが建っていく様子をアニメーションで見ることができます'
        },
        { 
            id: 'chart-container',
            title: '散布図',
            textPC: '点をクリックすると、地図上で該当のビルの詳細が表示されます',
            textSP: '点をタップすると、地図上で該当のビルの詳細が表示されます'
        },
        { 
            id: 'map-container',
            title: 'マップ上のビル',
            textPC: 'クリックすると各ビルの高さや用途、竣工時期などの詳細がわかります',
            textSP: 'タップすると各ビルの高さや用途、竣工時期などの詳細がわかります',
            onEnter: () => {
                if (featuresList.length > 0) {
                    const dummyFeature = featuresList.find(b => b.properties.ward === "千代田区") || featuresList[0];
                    const useStr = dummyFeature.properties.use ? `<br>用途: ${dummyFeature.properties.use}` : '';
                    helpDummyPopup = new maplibregl.Popup({ closeOnClick: false, closeButton: false, anchor: 'bottom', offset: calculateOffset(dummyFeature) })
                        .setLngLat(dummyFeature.geometry.coordinates)
                        .setHTML(`<strong>${dummyFeature.properties.name}</strong><br>高さ: ${dummyFeature.properties.height.toFixed(1)}m${useStr}<br>竣工: ${dummyFeature.properties.date}<br>${dummyFeature.properties.ward}`)
                        .addTo(map);
                }
            },
            onLeave: () => {
                if (helpDummyPopup) { helpDummyPopup.remove(); helpDummyPopup = null; }
            }
        },
        { 
            id: 'tour-part',
            title: '建築順に詳細をたどる',
            textPC: '選択中のエリア内に建ったビルを、時系列でたどることができます。<br>▶自動再生　←→手動送り',
            textSP: '選択中のエリア内に建ったビルを、時系列でたどることができます。<br>▶自動再生　←→手動送り',
            onEnter: () => {
                // 自動再生状態にする
                if (!tourMode) {
                    document.getElementById('tour-toggle-trigger').click();
                }
                if (!isTourPlaying) {
                    startTour();
                }
            },
            onLeave: () => {
                pauseTour(); // ステップを離れる時は一時停止
            }
        },
        { 
            id: 'view-toggle-container',
            title: '2D/3D切替',
            textPC: '真上から見る2D表示と、立体的に見る3D表示を切り替えることができます',
            textSP: '真上から見る2D表示と、立体的に見る3D表示を切り替えることができます'
        }
    ];

    function showCoachStep(index) {
        if (index < 0 || index >= coachSteps.length) {
            closeCoachMark();
            return;
        }
        
        if (currentStepIndex >= 0 && coachSteps[currentStepIndex].onLeave) {
            coachSteps[currentStepIndex].onLeave();
        }
        
        currentStepIndex = index;
        const step = coachSteps[index];
        if (step.onEnter) step.onEnter();
        
        const target = document.getElementById(step.id);
        if (!target) return;
        
        const rect = target.getBoundingClientRect();
        const pad = 5;
        
        mask.style.left = (rect.left - pad) + 'px';
        mask.style.top = (rect.top - pad) + 'px';
        mask.style.width = (rect.width + pad*2) + 'px';
        mask.style.height = (rect.height + pad*2) + 'px';
        
        const isMobile = window.innerWidth <= 768;
        document.getElementById('coach-title').innerHTML = step.title;
        document.getElementById('coach-text').innerHTML = isMobile ? step.textSP : step.textPC;
        document.getElementById('coach-step-count').innerText = `${index + 1} / ${coachSteps.length}`;
        
        document.getElementById('coach-prev').style.visibility = index === 0 ? 'hidden' : 'visible';
        document.getElementById('coach-next').innerText = index === coachSteps.length - 1 ? '完了' : '次へ';
        
        tooltip.style.display = 'block';
        
        setTimeout(() => {
            const tRect = tooltip.getBoundingClientRect();
            let top = rect.bottom + pad + 10;
            let left = rect.left;
            
            // 各ステップごとの配置微調整
            if (step.id === 'main-controls-row') {
                if (!isMobile) {
                    const dateRect = document.getElementById('dateDisplayContainer').getBoundingClientRect();
                    top = dateRect.top - tRect.height - 15;
                    left = 15; // 左端揃え
                } else {
                    top = rect.bottom + pad + 10;
                    left = 10; // 左寄せ
                }
            } else if (step.id === 'tour-part' && !isMobile) {
                top = rect.top - pad - tRect.height - 10; // ボタンより上
                left = rect.left;
            } else if (step.id === 'chart-container') {
                if (!isMobile) {
                    top = rect.top + 20; // 少し下げる
                    left = rect.left + 20;
                } else {
                    top = rect.top - tRect.height - 10;
                    left = window.innerWidth - tRect.width - 10; // 右寄せ
                }
            } else if (step.id === 'area-part' && isMobile) {
                top = rect.top - tRect.height - 10;
                left = window.innerWidth - tRect.width - 10; // 右寄せ
            } else if (step.id === 'view-toggle-container' && !isMobile) {
                top = rect.top;
                left = rect.left - tRect.width - 15; // トグルに被らないよう左に
            }
            
            // 一般的な画面はみ出し防止
            if (top + tRect.height > window.innerHeight) top = rect.top - pad - 10 - tRect.height;
            if (top < 5) top = 5;
            if (left + tRect.width > window.innerWidth) left = window.innerWidth - tRect.width - 10;
            if (left < 5) left = 5;
            
            tooltip.style.top = top + 'px';
            tooltip.style.left = left + 'px';
        }, 10);
    }

    function closeCoachMark() {
        tourOverlay.style.display = 'none';
        if (currentStepIndex >= 0 && coachSteps[currentStepIndex].onLeave) {
            coachSteps[currentStepIndex].onLeave();
        }
        currentStepIndex = -1;
        
        // コーチマーク開始前の状態に復元する
        if (!preCoachTourState.isOpen && tourMode !== null) {
            document.getElementById('nav-close').click(); // 閉じて終了する
        } else if (preCoachTourState.isOpen) {
            if (preCoachTourState.isPlaying && !isTourPlaying) {
                startTour();
            } else if (!preCoachTourState.isPlaying && isTourPlaying) {
                pauseTour();
            }
        }
    }

    document.getElementById('info-btn').addEventListener('click', () => {
        if (isPlaying) toggleMainPlay(); // 全体の再生も止める
        
        // 現在の状態を記憶
        preCoachTourState = {
            isOpen: (tourMode !== null),
            isPlaying: isTourPlaying
        };
        
        tourOverlay.style.display = 'block';
        showCoachStep(0);
    });
    
    document.getElementById('coach-close-btn').addEventListener('click', closeCoachMark);
    document.getElementById('coach-next').addEventListener('click', () => showCoachStep(currentStepIndex + 1));
    document.getElementById('coach-prev').addEventListener('click', () => showCoachStep(currentStepIndex - 1));
    // --- コーチマークここまで ---

    function handleKeydown(e, callback) {
        if (e.key === 'Enter' || e.key === ' ' || e.keyCode === 13 || e.keyCode === 32) {
            e.preventDefault();
            callback();
        }
    }

    allWardBtn.addEventListener('keydown', (e) => handleKeydown(e, resetToAll));
    document.getElementById('info-btn').addEventListener('keydown', (e) => handleKeydown(e, () => document.getElementById('info-btn').click()));
    tourToggleTrigger.addEventListener('keydown', (e) => handleKeydown(e, () => tourToggleTrigger.click()));
    
    let yearInterval = null;
    let yearTimeout = null;

    function stepYear(dir) {
        let currentYear = new Date(currentTime).getFullYear();
        let newYear = currentYear + dir;
        if (newYear < 1964) newYear = 1964;
        if (newYear > 2025) newYear = 2025;
        
        currentTime = new Date(newYear + "-12-31T23:59:59").getTime();
        if (currentTime < minTime) currentTime = minTime;
        if (currentTime > maxTime) currentTime = maxTime;
        
        syncTourIndexWithTime();
        needsMapUpdate = true;
        needsChartUpdate = true;
        
        if (display) display.innerText = newYear + "年";
        if (mobileSlider && !isDraggingTime) mobileSlider.value = currentTime;
    }

    function startStepYear(dir) {
        if (isPlaying) toggleMainPlay();
        stepYear(dir);
        yearTimeout = setTimeout(() => {
            yearInterval = setInterval(() => stepYear(dir), 100);
        }, 400);
    }

    function stopStepYear() {
        if (yearTimeout) { clearTimeout(yearTimeout); yearTimeout = null; }
        if (yearInterval) { clearInterval(yearInterval); yearInterval = null; }
    }

    const btnPrev = document.getElementById('year-prev');
    const btnNext = document.getElementById('year-next');

    btnPrev.addEventListener('mousedown', () => startStepYear(-1));
    btnPrev.addEventListener('touchstart', (e) => { e.preventDefault(); startStepYear(-1); });
    btnPrev.addEventListener('mouseup', stopStepYear);
    btnPrev.addEventListener('mouseleave', stopStepYear);
    btnPrev.addEventListener('touchend', stopStepYear);

    btnNext.addEventListener('mousedown', () => startStepYear(1));
    btnNext.addEventListener('touchstart', (e) => { e.preventDefault(); startStepYear(1); });
    btnNext.addEventListener('mouseup', stopStepYear);
    btnNext.addEventListener('mouseleave', stopStepYear);
    btnNext.addEventListener('touchend', stopStepYear);
    
    toggleBtn.onclick = toggleMainPlay;
    
    mobileSlider.min = minTime;
    mobileSlider.max = maxTime;
    mobileSlider.addEventListener('input', (e) => {
        if (isPlaying) toggleMainPlay();
        currentTime = parseInt(e.target.value);
        syncTourIndexWithTime();
        needsMapUpdate = true;
        needsChartUpdate = true;
    });

    function adjustDOMForMobile() {
        const isMobile = window.innerWidth <= 768;
        const appContainer = document.getElementById('app-container');
        const mobileContainer = document.getElementById('mobile-container');
        
        const controls = document.getElementById('controls-part');
        const mapCont = document.getElementById('map-container');
        const tour = document.getElementById('tour-part');
        const area = document.getElementById('area-part');
        const chart = document.getElementById('chart-container');
        const chartControlsLeft = document.getElementById('chart-controls-left');
        
        const yearBtns = document.querySelectorAll('.year-btn');
        
        if (isMobile) {
            appContainer.style.display = 'none';
            mobileContainer.style.display = 'flex';
            
            const btn = document.getElementById('toggleBtnMain');
            if (btn) {
                btn.style.background = '#f8fafc';
                btn.style.color = '#0f172a';
                btn.style.borderColor = '#cbd5e1';
                btn.innerHTML = isPlaying ? '<span>||</span><span>停止</span>' : '<span>▶</span><span>再生</span>';
            }
            const dateDisp = document.getElementById('dateDisplayMain');
            if(dateDisp) dateDisp.style.color = '#0284c7';
            yearBtns.forEach(b => b.style.color = '#0284c7');
            
            mobileContainer.appendChild(controls);
            mobileContainer.appendChild(mapCont);
            if(mapCont && tour) mapCont.appendChild(tour); 
            mobileContainer.appendChild(area);
            mobileContainer.appendChild(chart);
        } else {
            appContainer.style.display = 'flex';
            mobileContainer.style.display = 'none';
            
            const btn = document.getElementById('toggleBtnMain');
            if (btn) {
                btn.style.background = 'rgba(255,255,255,0.1)';
                btn.style.color = 'white';
                btn.style.borderColor = 'rgba(255,255,255,0.2)';
                btn.innerHTML = isPlaying ? '<span>||</span><span>停止</span>' : '<span>▶</span><span>再生</span>';
            }
            const dateDisp = document.getElementById('dateDisplayMain');
            if(dateDisp) dateDisp.style.color = '#38bdf8';
            yearBtns.forEach(b => b.style.color = '#38bdf8');
            
            if(chartControlsLeft) chartControlsLeft.appendChild(controls);
            
            const sidePanel = document.getElementById('side-panel');
            if(sidePanel) sidePanel.appendChild(area);
            
            const mainPanel = document.getElementById('main-panel');
            if(mainPanel) mainPanel.appendChild(mapCont);
            
            if(mapCont && tour) mapCont.appendChild(tour); 
            
            const bottomPanel = document.getElementById('bottom-panel');
            if(bottomPanel) bottomPanel.appendChild(chart);
        }
    }

    function updateButtonText() {
         if(!toggleBtn) return;
         const isMobile = window.innerWidth <= 768;
         if (isPlaying) {
             toggleBtn.innerHTML = '<span>||</span><span>停止</span>'; 
         } else {
             toggleBtn.innerHTML = '<span>▶</span><span>再生</span>'; 
         }
         if (isMobile) {
            toggleBtn.style.background = '#f8fafc';
            toggleBtn.style.color = '#0f172a';
            toggleBtn.style.borderColor = '#cbd5e1';
         } else {
            toggleBtn.style.background = 'rgba(255,255,255,0.1)';
            toggleBtn.style.color = 'white';
            toggleBtn.style.borderColor = 'rgba(255,255,255,0.2)';
         }
    }

    function checkLayout() {
        const isMobile = window.innerWidth <= 768;
        chartPadding = isMobile ? { top: 40, bottom: 45, left: 60, right: 30 } : { top: 40, bottom: 40, left: 80, right: 40 };
        adjustDOMForMobile();
        updateButtonText();
        
        // 移動を待ってから確実にリサイズを走らせる
        setTimeout(() => {
            resizeCanvas();
            updateScrollIndicator();
        }, 50);
    }
    window.addEventListener('resize', checkLayout);
    
    document.addEventListener('DOMContentLoaded', () => { 
        initWardCounter();
        setTimeout(() => { checkLayout(); renderLoop(); }, 100); 
    });

    function resizeCanvas() {
        const container = document.getElementById('chart-container');
        if (!container || container.clientWidth === 0) return;
        canvas.width = container.clientWidth; canvas.height = container.clientHeight;
        setupLabels(); 
        needsChartUpdate = true;
    }

    function getX(timestamp) {
        const innerWidth = canvas.width - chartPadding.left - chartPadding.right;
        const ratio = (timestamp - minTime) / (maxTime - minTime);
        return chartPadding.left + (ratio * innerWidth);
    }

    function getY(height) {
        const innerHeight = canvas.height - chartPadding.top - chartPadding.bottom;
        const ratio = height / 500;
        return (canvas.height - chartPadding.bottom) - (ratio * innerHeight);
    }
    
    function getTimeFromX(x) {
        const innerWidth = canvas.width - chartPadding.left - chartPadding.right;
        let ratio = (x - chartPadding.left) / innerWidth;
        ratio = Math.max(0, Math.min(1, ratio));
        return minTime + ratio * (maxTime - minTime);
    }

    function setupLabels() {
        const yArea = document.getElementById('y-axis-labels');
        const xArea = document.getElementById('x-axis-labels');
        yArea.innerHTML = ''; xArea.innerHTML = '';
        
        const vLabel = document.querySelector('.vertical-label');
        if (vLabel) {
            vLabel.style.left = (chartPadding.left - 55) + 'px'; 
            vLabel.style.top = (getY(500) - 20) + 'px'; 
            vLabel.innerHTML = '高さ(m)'; 
        }
        
        for (let h = 0; h <= 500; h += 100) {
            const div = document.createElement('div');
            div.className = 'chart-axis y-label'; div.innerText = h;
            div.style.left = (chartPadding.left - 40) + 'px'; div.style.top = getY(h) + 'px';
            yArea.appendChild(div);
        }
        
        const isMobile = window.innerWidth <= 768;
        let labels = [];
        if (isMobile) {
            labels = [
                {year: 1965, text: "1965"}, {year: 1970, text: "70"}, {year: 1980, text: "80"},
                {year: 1990, text: "90"}, {year: 2000, text: "2000"}, {year: 2010, text: "10"},
                {year: 2020, text: "20"}, {year: 2025, text: "25年"}
            ];
        } else {
            labels = [
                {year: 1965, text: "1965"}, {year: 1970, text: "70"}, {year: 1975, text: "75"},
                {year: 1980, text: "80"}, {year: 1985, text: "85"}, {year: 1990, text: "90"},
                {year: 1995, text: "95"}, {year: 2000, text: "2000"}, {year: 2005, text: "05"},
                {year: 2010, text: "10"}, {year: 2015, text: "15"}, {year: 2020, text: "20"}, {year: 2025, text: "25年"}
            ];
        }
        
        labels.forEach(item => {
            const time = new Date(item.year + "-01-01").getTime();
            const div = document.createElement('div');
            div.className = 'chart-axis x-label'; div.innerText = item.text;
            div.style.left = getX(time) + 'px'; 
            div.style.top = isMobile ? '' : (canvas.height - chartPadding.bottom + 5) + 'px';
            xArea.appendChild(div);
        });
    }

    function drawPointsBatched(list, alpha, withOutline, outlineColor = 'white') {
        if (list.length === 0) return;
        const isMobile = window.innerWidth <= 768;

        if (withOutline) {
            ctx.globalAlpha = 1.0;
            const radius = 3;
            const outlineRadius = outlineColor === 'yellow' ? (isMobile ? 6.0 : 7.0) : (isMobile ? 4.0 : 4.5); 
            
            list.forEach(f => {
                const x = getX(f.properties.timestamp);
                const y = getY(f.properties.height);
                
                ctx.beginPath();
                ctx.arc(x, y, outlineRadius, 0, Math.PI * 2);
                ctx.fillStyle = outlineColor;
                ctx.fill();
                
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fillStyle = f.properties.color;
                ctx.fill();
            });
        } else {
            ctx.globalAlpha = alpha;
            const byColor = {};
            list.forEach(f => {
                const c = f.properties.color;
                if (!byColor[c]) byColor[c] = [];
                byColor[c].push(f);
            });

            for (const color in byColor) {
                ctx.beginPath();
                byColor[color].forEach(f => {
                    const x = getX(f.properties.timestamp);
                    const y = getY(f.properties.height);
                    ctx.moveTo(x + 3, y);
                    ctx.arc(x, y, 3, 0, Math.PI * 2);
                });
                ctx.fillStyle = color;
                ctx.fill();
            }
            ctx.globalAlpha = 1.0;
        }
    }

    function drawChart() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        const bottomY = canvas.height - chartPadding.bottom;
        const topY = chartPadding.top;
        const leftX = chartPadding.left;
        const rightX = canvas.width - chartPadding.right;
        const barTopY = topY - 24; 

        ctx.lineWidth = 1;
        for (let year = 1965; year <= 2025; year += 5) {
            const x = getX(new Date(year + "-01-01").getTime());
            ctx.strokeStyle = '#94a3b8'; ctx.beginPath(); ctx.moveTo(x, bottomY); ctx.lineTo(x, bottomY + 5); ctx.stroke();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)'; ctx.beginPath(); ctx.moveTo(x, topY); ctx.lineTo(x, bottomY); ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        for (let h = 100; h <= 500; h += 100) {
            const y = getY(h); ctx.beginPath(); ctx.moveTo(leftX, y); ctx.lineTo(rightX, y); ctx.stroke();
        }

        const regularPoints = [], highlightPoints = [], clickedPoint = [];

        featuresList.forEach(f => {
            if (f.properties.timestamp > currentTime) return;
            let isCurrentTourBuilding = false;
            if (tourMode && currentTourBuildings.length > 0 && currentBuildingIndex >= 0 && currentBuildingIndex < currentTourBuildings.length) {
                if (f.properties.id == currentTourBuildings[currentBuildingIndex].properties.id) {
                    isCurrentTourBuilding = true;
                }
            }
            if (f.properties.id == clickedBuildingId || isCurrentTourBuilding) clickedPoint.push(f);
            else if (selectedWard && f.properties.ward === selectedWard) highlightPoints.push(f);
            else regularPoints.push(f);
        });

        let hasFocus = selectedWard || clickedBuildingId;
        
        // 散布図の点を確実に描画
        drawPointsBatched(regularPoints, hasFocus ? 0.4 : 1.0, false);
        drawPointsBatched(highlightPoints, 1.0, true, 'white');
        drawPointsBatched(clickedPoint, 1.0, true, 'yellow');

        const currentX = getX(currentTime);

        ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(currentX, barTopY); ctx.lineTo(currentX, bottomY); ctx.stroke();
        
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath(); ctx.moveTo(currentX - 8, barTopY); ctx.lineTo(currentX + 8, barTopY); ctx.lineTo(currentX, barTopY + 12); ctx.fill();
        ctx.beginPath(); ctx.moveTo(currentX - 8, bottomY); ctx.lineTo(currentX + 8, bottomY); ctx.lineTo(currentX, bottomY - 12); ctx.fill();
    }

    // スクロールインジケーターとフェードの制御
    function updateScrollIndicator() {
        const isMobile = window.innerWidth <= 768;
        if (isMobile) {
            const canScrollLeft = wardListWrapper.scrollLeft > 0;
            const canScrollRight = wardListWrapper.scrollWidth > wardListWrapper.scrollLeft + wardListWrapper.clientWidth + 2;
            
            document.getElementById('scroll-left').style.display = canScrollLeft ? 'flex' : 'none';
            document.getElementById('fade-left').style.display = canScrollLeft ? 'block' : 'none';
            
            document.getElementById('scroll-right').style.display = canScrollRight ? 'flex' : 'none';
            document.getElementById('fade-right').style.display = canScrollRight ? 'block' : 'none';
        } else {
            const canScrollUp = wardListWrapper.scrollTop > 0;
            const canScrollDown = wardListWrapper.scrollHeight > wardListWrapper.scrollTop + wardListWrapper.clientHeight + 2;
            
            document.getElementById('scroll-up').style.display = canScrollUp ? 'flex' : 'none';
            document.getElementById('fade-top').style.display = canScrollUp ? 'block' : 'none';
            
            document.getElementById('scroll-down').style.display = canScrollDown ? 'flex' : 'none';
            document.getElementById('fade-bottom').style.display = canScrollDown ? 'block' : 'none';
        }
    }
    wardListWrapper.addEventListener('scroll', updateScrollIndicator);
    
    document.getElementById('scroll-up').onclick = () => wardListWrapper.scrollBy({ top: -80, behavior: 'smooth' });
    document.getElementById('scroll-down').onclick = () => wardListWrapper.scrollBy({ top: 80, behavior: 'smooth' });
    document.getElementById('scroll-left').onclick = () => wardListWrapper.scrollBy({ left: -110, behavior: 'smooth' });
    document.getElementById('scroll-right').onclick = () => wardListWrapper.scrollBy({ left: 110, behavior: 'smooth' });

    function initWardCounter() {
        wardList.innerHTML = '';
        sortedAreas.forEach(name => {
            const row = document.createElement('div');
            row.className = 'ward-row' + (selectedWard === name ? ' active' : ''); 
            row.dataset.ward = name;
            row.tabIndex = 0;
            row.setAttribute('role', 'button');
            row.innerHTML = `<span class="ward-name">${name}</span>
            <span class="ward-count" id="count-${name}">0</span>`;
            wardList.appendChild(row);
        });
        updateScrollIndicator();
    }

    wardList.addEventListener('keydown', (e) => { 
        const row = e.target.closest('.ward-row'); 
        if (row) {
            handleKeydown(e, () => {
                if (row.dataset.ward === '全域') resetToAll();
                else selectWard(row.dataset.ward); 
            });
        }
    });

    function updateWardCounter() {
        const currentCounts = {};
        sortedAreas.forEach(w => currentCounts[w] = 0);
        let totalCount = 0;
        
        const limit = lastRenderedCount >= 0 ? lastRenderedCount : 0;
        for (let i = 0; i < limit; i++) {
            const w = featuresList[i].properties.ward;
            if (currentCounts.hasOwnProperty(w)) currentCounts[w]++;
            totalCount++;
        }

        const allEl = document.getElementById('count-全域');
        if (allEl && allEl.innerText != totalCount) allEl.innerText = totalCount;
        
        if (allWardBtn) {
            if (selectedWard === null && !allWardBtn.classList.contains('active')) allWardBtn.classList.add('active');
            else if (selectedWard !== null && allWardBtn.classList.contains('active')) allWardBtn.classList.remove('active');
        }

        sortedAreas.forEach(name => {
            const el = document.getElementById(`count-${name}`);
            if (el && el.innerText != currentCounts[name]) el.innerText = currentCounts[name];
            
            const row = el ? el.closest('.ward-row') : null;
            if (row) {
                if (selectedWard === name && !row.classList.contains('active')) row.classList.add('active');
                else if (selectedWard !== name && row.classList.contains('active')) row.classList.remove('active');
            }
        });
    }

    function updateNavUI() {
        navLabel.innerText = selectedWard ? selectedWard : "全域";
        
        if (tourMode === 'global' || (tourMode === 'ward' && selectedWard)) {
            tourPanelOverlay.classList.add('active');
            tourToggleTrigger.classList.add('active');
            navContainer.classList.add('active');
            
            navText.innerText = `${currentBuildingIndex + 1} / ${currentTourBuildings.length}`;
            navPrev.disabled = currentBuildingIndex <= 0; 
            navNext.disabled = currentBuildingIndex >= currentTourBuildings.length - 1;
            
            if (isTourPlaying) { 
                playIcon.innerHTML = '<div style="display:flex; gap:2px; height:12px; align-items:center;"><div style="width:4px; height:100%; background:currentColor;"></div><div style="width:4px; height:100%; background:currentColor;"></div></div>';
                navPlayText.classList.add('active'); 
            } else { 
                playIcon.innerHTML = '▶';
                navPlayText.classList.remove('active'); 
            }
        } else {
            tourPanelOverlay.classList.remove('active');
            tourToggleTrigger.classList.remove('active');
            navContainer.classList.remove('active');
        }
    }
    
    function syncTourIndexWithTime() {
        if (tourMode && !isTourPlaying) {
            let newIdx = currentTourBuildings.findIndex(b => b.properties.timestamp > currentTime);
            if (newIdx === -1) newIdx = currentTourBuildings.length; 
            if (currentBuildingIndex !== newIdx - 1) {
                currentBuildingIndex = newIdx - 1;
                updateNavUI();
            }
        }
    }
    
    function startProgress() {
        const bar = document.getElementById('tour-progress-bar');
        if (!bar) return;
        bar.style.transition = 'none';
        bar.style.width = '0%';
        void bar.offsetWidth; 
        bar.style.transition = 'width 4s linear';
        bar.style.width = '100%';
    }

    function stopProgress() {
        const bar = document.getElementById('tour-progress-bar');
        if (!bar) return;
        bar.style.transition = 'none';
        bar.style.width = '0%';
    }
    
    function flyToAndShowPopup(f) {
        if (!f) return;
        clickedBuildingId = f.properties.id;
        
        let targetZoom = map.getZoom(); // 現在のズーム率を維持
        
        map.flyTo({ 
            center: f.geometry.coordinates, 
            zoom: targetZoom, 
            pitch: is3DMode ? 60 : 0, 
            padding: {top: 0, bottom: 0, left: 0, right: 0}, // 画面のど真ん中に配置
            speed: 0.6,
            curve: 1.8,
            essential: true
        });
        showPopupAtTop(f); needsChartUpdate = true;
    }
    
    function goToBuilding(index) {
        if (index < 0 || index >= currentTourBuildings.length) { pauseTour(); return; }
        currentBuildingIndex = index;
        const f = currentTourBuildings[index];
        if (f.properties.timestamp > currentTime || f.properties.timestamp < currentTime) {
            currentTime = f.properties.timestamp;
            updateMapState(currentTime, true); 
            needsChartUpdate = true;
        }
        flyToAndShowPopup(f); updateNavUI();
    }

    function playTourTick() {
        if (currentBuildingIndex >= currentTourBuildings.length - 1) { pauseTour(); return; }
        goToBuilding(currentBuildingIndex + 1);
        startProgress();
    }
    
    function pauseTour() { 
        isTourPlaying = false; 
        clearInterval(tourTimer); 
        updateNavUI(); 
        stopProgress();
    }
    
    function startTour() {
        if (isPlaying) toggleMainPlay(); 
        isTourPlaying = true;
        
        if (currentBuildingIndex >= currentTourBuildings.length - 1) {
            currentBuildingIndex = -1;
            if(tourMode === 'global') {
                currentTime = minTime;
                updateMapState(currentTime, true);
                needsChartUpdate = true;
            } else if (tourMode === 'ward') {
                if (currentTourBuildings.length > 0) {
                    currentTime = currentTourBuildings[0].properties.timestamp;
                    updateMapState(currentTime, true);
                    needsChartUpdate = true;
                }
            }
        }
        updateNavUI(); 
        startProgress();
        if (currentBuildingIndex < currentTourBuildings.length - 1) {
            goToBuilding(currentBuildingIndex + 1);
        }
        tourTimer = setInterval(() => {
            if (currentBuildingIndex >= currentTourBuildings.length - 1) {
                currentBuildingIndex = -1;
                if(tourMode === 'global') {
                    currentTime = minTime;
                    updateMapState(currentTime, true);
                    needsChartUpdate = true;
                } else if (tourMode === 'ward') {
                    if (currentTourBuildings.length > 0) {
                        currentTime = currentTourBuildings[0].properties.timestamp;
                        updateMapState(currentTime, true);
                        needsChartUpdate = true;
                    }
                }
            }
            goToBuilding(currentBuildingIndex + 1);
            startProgress();
        }, 4000); 
    }
    
    function resetMapColor() {
        if (!map.getLayer('building-3d')) return;
        map.setPaintProperty('building-3d', 'fill-extrusion-color', ['get', 'color']);
    }
    
    navPlayText.addEventListener('click', () => { 
        isTourPlaying ? pauseTour() : startTour(); 
    });
    
    navPrev.addEventListener('click', () => { pauseTour(); goToBuilding(currentBuildingIndex - 1); });
    navNext.addEventListener('click', () => { pauseTour(); goToBuilding(currentBuildingIndex + 1); });
    
    tourToggleTrigger.addEventListener('click', () => {
        if (!tourMode) {
            selectedWard = null; 
            resetMapColor();
            tourMode = 'global'; 
            currentTourBuildings = featuresList; 
            
            let newIdx = currentTourBuildings.findIndex(b => b.properties.timestamp > currentTime);
            if (newIdx === -1) newIdx = currentTourBuildings.length; 
            currentBuildingIndex = newIdx - 1; 
            
            updateMapState(currentTime, true);
            needsChartUpdate = true;
            startTour();
        }
    });

    function resetToAll() {
        exitTourMode();
        selectedWard = null;
        needsCounterUpdate = true;
        resetMapColor();
        const isMobile = window.innerWidth <= 768;
        const center = isMobile ? [139.764887, 35.643448] : [139.75, 35.68];
        const zoom = isMobile ? 11.3 : 12;
        map.flyTo({ center: center, zoom: zoom, pitch: is3DMode ? 60 : 0, padding: {top: 0, bottom: 0, left: 0, right: 0} }); 
    }

    function exitTourMode() {
        pauseTour();
        clickedBuildingId = null;
        if (currentPopup) { currentPopup.remove(); currentPopupFeature = null; }
        tourMode = null;
        currentTourBuildings = [];
        currentBuildingIndex = -1;
        updateNavUI();
        resetMapColor();
        needsCounterUpdate = true;
        needsChartUpdate = true;
    }
    navCloseBtn.addEventListener('click', exitTourMode);

    function selectWard(name) {
        pauseTour(); clickedBuildingId = null;
        if(currentPopup) { currentPopup.remove(); currentPopupFeature = null; }

        if (selectedWard === name) {
            resetToAll();
        } else {
            selectedWard = name; tourMode = 'ward'; currentTourBuildings = featuresList.filter(f => f.properties.ward === name); 
            
            let newIdx = currentTourBuildings.findIndex(b => b.properties.timestamp > currentTime);
            if (newIdx === -1) newIdx = currentTourBuildings.length; 
            currentBuildingIndex = newIdx - 1; 
            
            updateNavUI();
            
            map.setPaintProperty('building-3d', 'fill-extrusion-color', [
                'case',
                ['==', ['get', 'ward'], selectedWard], ['get', 'color'],
                ['get', 'muted_color']
            ]);
            
            if(wardData[name]) {
                const isMobile = window.innerWidth <= 768;
                if (wardData[name].is_custom) {
                    const pcZoom = wardData[name].custom_zoom;
                    const targetZoom = isMobile ? pcZoom - 1 : pcZoom;
                    const center = wardData[name].center;
                    setTimeout(() => { map.flyTo({ center: center, zoom: targetZoom, pitch: is3DMode ? 60 : 0, padding: {top: 0, bottom: 0, left: 0, right: 0}, essential: true }); }, 100);
                } else {
                    let pad = isMobile ? {top: 100, bottom: 20, left: 20, right: 20} : {top: 80, bottom: 80, left: 300, right: 80};
                    map.fitBounds(wardBounds[name], { padding: pad, maxZoom: 14.5, pitch: is3DMode ? 60 : 0 });
                }
            }
        }
        needsCounterUpdate = true; needsChartUpdate = true;
    }

    function updateMapState(time, force = false) {
        let visibleCount = 0;
        for (let i = 0; i < featuresList.length; i++) {
            if (featuresList[i].properties.timestamp <= time) visibleCount = i + 1;
            else break;
        }

        if (visibleCount !== lastRenderedCount) {
            pendingMapUpdate = true;
        }

        const now = Date.now();
        if (pendingMapUpdate && (force || now - lastMapUpdateTime > 80)) {
            map.setFilter('building-3d', ['<=', ['get', 'timestamp'], time]);
            
            // 2D用のアウトラインレイヤーも同様にフィルタリング
            if (map.getLayer('building-2d-outline')) {
                map.setFilter('building-2d-outline', ['<=', ['get', 'timestamp'], time]);
            }
            
            lastRenderedCount = visibleCount;
            needsCounterUpdate = true; 
            lastMapUpdateTime = now;
            pendingMapUpdate = false;
        }
    }

    function renderLoop() {
        if (display) display.innerText = new Date(currentTime).getFullYear() + "年";
        if (mobileSlider && !isDraggingTime) mobileSlider.value = currentTime;
        
        if (needsMapUpdate && map.getSource('buildings')) {
            updateMapState(currentTime, false);
            needsMapUpdate = false;
        }
        
        if (needsCounterUpdate) {
            updateWardCounter();
            needsCounterUpdate = false;
        }
        
        if (needsChartUpdate) {
            drawChart();
            needsChartUpdate = false;
        }
        animationFrameId = requestAnimationFrame(renderLoop);
    }
    
    function mainTick() {
        const interval = 1000 / 30;
        let nextTime = currentTime + ((maxTime - minTime) / (8000 / interval)); 
        
        if (nextTime >= maxTime) {
            nextTime = maxTime;
            clearInterval(timer);
            isPlaying = false;
            updateButtonText();
            updateMapState(nextTime, true); 
        }
        
        currentTime = nextTime;
        syncTourIndexWithTime(); 
        needsMapUpdate = true; 
        needsChartUpdate = true;
    }
    
    function toggleMainPlay() {
        pauseTour(); 
        if (isPlaying) { 
            clearInterval(timer); isPlaying = false; updateButtonText(); 
            updateMapState(currentTime, true); 
        } 
        else { 
            if (selectedWard || clickedBuildingId) {
                if (!selectedWard) { 
                    clickedBuildingId = null; tourMode = null; currentTourBuildings = []; updateNavUI(); if(currentPopup) currentPopup.remove(); 
                    resetToAll(); 
                } 
                else { clickedBuildingId = null; if(currentPopup) currentPopup.remove(); }
            } else { clickedBuildingId = null; if(currentPopup) currentPopup.remove(); }
            
            if(!selectedWard) resetMapColor();

            isPlaying = true; 
            
            if (currentTime >= maxTime) {
                currentTime = minTime;
                updateMapState(currentTime, true);
            }
            
            updateButtonText(); 
            timer = setInterval(mainTick, 1000 / 30); 
        }
    }

    wardList.addEventListener('click', (e) => { 
        const row = e.target.closest('.ward-row'); 
        if (row) {
            if (row.dataset.ward === '全域') resetToAll();
            else selectWard(row.dataset.ward); 
        }
    });
    
    allWardBtn.addEventListener('click', () => resetToAll());

    function handleDragStart(x) {
        const currentX = getX(currentTime);
        if (Math.abs(x - currentX) < 30) { 
            isDraggingTime = true; hasDragged = false;
            if (isPlaying) toggleMainPlay();
            return true;
        }
        return false;
    }

    function handleDragMove(x) {
        if (isDraggingTime) {
            hasDragged = true;
            currentTime = getTimeFromX(x);
            updateMapState(currentTime, false);
            syncTourIndexWithTime();
            needsChartUpdate = true;
            return true;
        }
        return false;
    }

    canvas.addEventListener('mousedown', (e) => { const rect = canvas.getBoundingClientRect(); handleDragStart(e.clientX - rect.left); });
    window.addEventListener('mouseup', () => { 
        if(isDraggingTime) { isDraggingTime = false; updateMapState(currentTime, true); needsCounterUpdate = true; }
    });
    
    canvas.addEventListener('touchstart', (e) => { const rect = canvas.getBoundingClientRect(); if(handleDragStart(e.touches[0].clientX - rect.left)) e.preventDefault(); }, {passive: false});
    window.addEventListener('touchend', () => { 
        if(isDraggingTime) { isDraggingTime = false; updateMapState(currentTime, true); needsCounterUpdate = true; }
    });
    
    let lastTouchMove = 0;
    canvas.addEventListener('touchmove', (e) => { 
        const now = Date.now();
        if (now - lastTouchMove > 30) {
            const rect = canvas.getBoundingClientRect(); 
            if(handleDragMove(e.touches[0].clientX - rect.left)) e.preventDefault(); 
            lastTouchMove = now;
        }
    }, {passive: false});

    canvas.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        if (handleDragMove(mouseX)) return; 

        let minDist = 10, found = null;
        featuresList.forEach(f => {
            if (f.properties.timestamp > currentTime) return;
            const dist = Math.sqrt((getX(f.properties.timestamp) - mouseX)**2 + (getY(f.properties.height) - mouseY)**2);
            if (dist < minDist) { minDist = dist; found = f; }
        });

        const currentX = getX(currentTime);

        if (found) {
            hoveredBuildingId = found.properties.id; 
            canvas.style.cursor = 'pointer';
            chartTooltip.style.display = 'block'; 
            chartTooltip.style.left = (e.clientX + 10) + 'px'; 
            chartTooltip.style.top = (e.clientY - 30) + 'px';
            chartTooltip.innerHTML = `<strong>${found.properties.name}</strong><br>${found.properties.height.toFixed(1)}m / ${found.properties.date}`;
        } else {
            hoveredBuildingId = null; 
            chartTooltip.style.display = 'none';
            if (Math.abs(mouseX - currentX) < 15) canvas.style.cursor = 'ew-resize'; 
            else canvas.style.cursor = 'default'; 
        }
        needsChartUpdate = true;
    });
    
    canvas.addEventListener('mouseleave', () => { hoveredBuildingId = null; chartTooltip.style.display = 'none'; needsChartUpdate = true; });

    canvas.addEventListener('click', (e) => {
        if (hasDragged) { hasDragged = false; return; } 
        if (hoveredBuildingId) {
            const f = featuresList.find(feat => feat.id == hoveredBuildingId);
            if (f) {
                pauseTour(); flyToAndShowPopup(f);
                if (tourMode) { const idx = currentTourBuildings.findIndex(b => b.id == f.id); if(idx !== -1) { currentBuildingIndex = idx; updateNavUI(); } }
            }
        }
    });

    function showPopupAtTop(f) {
        if(currentPopup) currentPopup.remove();
        currentPopupFeature = f;
        if (hoverPopup.isOpen()) hoverPopup.remove();
        
        const useStr = f.properties.use ? `<br>用途: ${f.properties.use}` : '';
        const myId = f.properties.id;
        
        currentPopup = new maplibregl.Popup({ closeButton: true, closeOnClick: false, offset: calculateOffset(f), anchor: 'bottom' })
            .setLngLat(f.geometry.coordinates)
            .setHTML(`<strong>${f.properties.name}</strong><br>高さ: ${f.properties.height.toFixed(1)}m${useStr}<br>竣工: ${f.properties.date}<br>${f.properties.ward}`) 
            .addTo(map);
            
        currentPopup.on('close', () => {
            if (clickedBuildingId == myId) {
                clickedBuildingId = null; 
                currentPopupFeature = null;
                if(!selectedWard && tourMode !== 'global') resetMapColor();
                needsChartUpdate = true;
            }
        });
    }
    
    function calculateOffset(f) {
        if (!f || !f.properties.height) return [0, -20];
        const zoom = map.getZoom();
        const metersPerPixel = 156543.03392 * Math.cos(f.geometry.coordinates[1] * Math.PI / 180) / Math.pow(2, zoom);
        const currentPitch = map.getPitch();
        const pitchFactor = currentPitch > 0 ? Math.sin(currentPitch * Math.PI / 180) * 1.3 : 0; 
        const displayHeight = f.properties.height * 2;
        return [0, -1 * (displayHeight / metersPerPixel) * pitchFactor - 10];
    }

    map.on('load', () => {
        map.addSource('buildings', { "type": "geojson", "data": geojson });
        
        // 3Dビル描画レイヤー
        map.addLayer({ 
            "id": "building-3d", 
            "type": "fill-extrusion", 
            "source": "buildings", 
            "filter": ['<=', ['get', 'timestamp'], currentTime],
            "paint": { 
                "fill-extrusion-color": ['get', 'color'], 
                "fill-extrusion-height-transition": { "duration": 0 }, 
                "fill-extrusion-height": ['*', ['get', 'height'], 2],
                "fill-extrusion-base": 0, 
                "fill-extrusion-opacity": 0.9 
            } 
        });

        // 2D表示時の白い縁取り（アウトライン）レイヤー。初期状態では透明（opacity=0）
        map.addLayer({
            "id": "building-2d-outline",
            "type": "line",
            "source": "buildings",
            "filter": ['<=', ['get', 'timestamp'], currentTime],
            "paint": {
                "line-color": "#ffffff",
                "line-width": 0.5,
                "line-opacity": 0 
            }
        });

        updateMapState(currentTime, true);

        map.on('click', (e) => {
            const features = map.queryRenderedFeatures(e.point, { layers: ['building-3d'] });
            if (!features.length) return;

            const targetId = features[0].properties.id;
            const originalFeature = featuresList.find(item => item.properties.id == targetId);
            if (!originalFeature) return;

            if (isPlaying) toggleMainPlay();

            pauseTour();
            if (clickedBuildingId == originalFeature.properties.id) {
                clickedBuildingId = null; 
                if(!selectedWard && tourMode !== 'global') resetMapColor();
                if(currentPopup) currentPopup.remove();
            } else {
                flyToAndShowPopup(originalFeature);
                if (tourMode) { 
                    const idx = currentTourBuildings.findIndex(b => b.properties.id == originalFeature.properties.id); 
                    if(idx !== -1) { currentBuildingIndex = idx; updateNavUI(); } 
                }
            }
            needsChartUpdate = true; needsCounterUpdate = true;
        });
        
        map.on('mousemove', (e) => { 
            const features = map.queryRenderedFeatures(e.point, { layers: ['building-3d'] });
            if (!features.length) {
                map.getCanvas().style.cursor = ''; 
                hoveredMapBuildingId = null; 
                hoverPopup.remove(); 
                needsChartUpdate = true;
                return;
            }

            const targetId = features[0].properties.id;
            const orig = featuresList.find(item => item.properties.id == targetId);

            map.getCanvas().style.cursor = 'pointer'; 
            
            if (targetId == clickedBuildingId) { 
                if (hoverPopup.isOpen()) hoverPopup.remove(); 
                hoveredMapBuildingId = null; 
                return; 
            }
            
            if (targetId !== hoveredMapBuildingId) {
                hoveredMapBuildingId = targetId;
                if (orig) {
                    const offset = calculateOffset(orig);
                    const hoverUseStr = orig.properties.use ? `<br>用途: ${orig.properties.use}` : '';
                    hoverPopup.setOffset([offset[0], offset[1] - 10]).setLngLat(orig.geometry.coordinates).setHTML(`<strong>${orig.properties.name}</strong><br>高さ: ${orig.properties.height.toFixed(1)}m${hoverUseStr}<br>竣工: ${orig.properties.date}<br>${orig.properties.ward}`).addTo(map);
                    needsChartUpdate = true; 
                }
            }
        });
        
        map.on('mouseout', () => { 
            map.getCanvas().style.cursor = ''; 
            hoveredMapBuildingId = null; 
            hoverPopup.remove(); 
            needsChartUpdate = true; 
        });
        
        map.on('move', () => {
            if (currentPopup && currentPopupFeature) currentPopup.setOffset(calculateOffset(currentPopupFeature));
            if (hoveredMapBuildingId && hoverPopup.isOpen()) {
                const f = featuresList.find(item => item.properties.id == hoveredMapBuildingId);
                if(f) hoverPopup.setOffset([calculateOffset(f)[0], calculateOffset(f)[1] - 10]);
            }
        });

        currentTime = minTime; updateButtonText(); updateNavUI(); timer = setInterval(mainTick, 1000 / 30);
    });
