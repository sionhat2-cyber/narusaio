// 캘린더 앱 - 재작성 버전 (월 이동/오늘, 일정 추가·삭제, 로컬스토리지, 다크 모드)
(() => {
  // 로그인 체크
  const USER_KEY = 'user.info.v1';
  try {
    const userInfo = localStorage.getItem(USER_KEY);
    if (!userInfo) {
      window.location.href = 'login.html';
      return;
    }
    const user = JSON.parse(userInfo);
    if (!user.userId || !user.userName) {
      window.location.href = 'login.html';
      return;
    }
  } catch (e) {
    window.location.href = 'login.html';
    return;
  }

  // 요소 참조
  const dateGrid = document.getElementById('dateGrid');
  const currentMonthLabel = document.getElementById('currentMonthLabel');
  const prevBtn = document.getElementById('prevMonth');
  const nextBtn = document.getElementById('nextMonth');
  const todayBtn = document.getElementById('goToday');
  const darkToggle = document.getElementById('darkToggle');
  const addHomeworkBtn = document.getElementById('addHomeworkBtn');

  const modal = document.getElementById('eventModal');
  const modalTitle = document.getElementById('eventModalTitle');
  const modalBackdrop = modal.querySelector('.modal-backdrop');
  const closeModalBtn = document.getElementById('closeModal');
  const eventForm = document.getElementById('eventForm');
  const eventInput = document.getElementById('eventInput');
  const eventList = document.getElementById('eventList');
  // 숙제 모달 요소
  const homeworkModal = document.getElementById('homeworkModal');
  const closeHomeworkModalBtn = document.getElementById('closeHomeworkModal');
  const homeworkForm = document.getElementById('homeworkForm');
  const homeworkName = document.getElementById('homeworkName');
  const homeworkStart = document.getElementById('homeworkStart');
  const homeworkEnd = document.getElementById('homeworkEnd');
  const homeworkPages = document.getElementById('homeworkPages'); // legacy (not used for new UI)
  const pageStart = document.getElementById('homeworkPageStart');
  const pageEnd = document.getElementById('homeworkPageEnd');
  const probStart = document.getElementById('homeworkProblemStart');
  const probEnd = document.getElementById('homeworkProblemEnd');
  const pagesRange = document.getElementById('pagesRange');
  const problemsRange = document.getElementById('problemsRange');
  const homeworkTypeSwitch = document.getElementById('homeworkTypeSwitch');
  const pagesLabel = document.getElementById('pagesLabel');
  const typeText = document.getElementById('typeText');
  const startRefHint = document.getElementById('startRefHint');

  // 상태
  let viewYear;
  let viewMonth; // 0-11
  let selectedDateKey = null; // 'YYYY-MM-DD'

  // 저장 키
  const STORAGE_KEY = 'calendar.events.v1';
  const THEME_KEY = 'calendar.theme.v1';

  // 유틸
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymdOf = (y, mIdx, d) => `${y}-${pad2(mIdx + 1)}-${pad2(d)}`;
  const todayYmd = () => {
    const t = new Date();
    return ymdOf(t.getFullYear(), t.getMonth(), t.getDate());
  };

  const loadEvents = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const data = raw ? JSON.parse(raw) : {};
      // 기존 데이터 형식 마이그레이션 (문자열 배열 -> 객체 배열)
      const migrated = {};
      for (const [date, events] of Object.entries(data)) {
        if (Array.isArray(events) && events.length > 0) {
          if (typeof events[0] === 'string') {
            // 기존 형식: 문자열 배열
            migrated[date] = events.map(text => ({ text, completed: false }));
          } else {
            // 새로운 형식: 객체 배열
            migrated[date] = events;
          }
        }
      }
      return migrated;
    } catch {
      return {};
    }
  };
  const saveEvents = (obj) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    // storage 이벤트 트리거
    window.dispatchEvent(new StorageEvent('storage', {
      key: STORAGE_KEY,
      newValue: JSON.stringify(obj),
      storageArea: localStorage
    }));
  };

  const setTheme = (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    darkToggle.checked = theme === 'dark';
  };
  const initTheme = () => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return setTheme(saved);
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    setTheme(prefersDark ? 'dark' : 'light');
  };

  // 모달
  const openModal = (ymd) => {
    selectedDateKey = ymd;
    modalTitle.textContent = `${ymd} 일정`;
    eventInput.value = '';
    renderEventList();
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => eventInput.focus(), 0);
  };
  const closeModal = () => {
    modal.classList.remove('show');
    modal.setAttribute('aria-hidden', 'true');
    selectedDateKey = null;
  };

  // 숙제 진행예정일 달력 렌더링 (달력3)
  let selectedScheduleDates = new Set(); // 사용자가 선택/해제한 날짜
  let deselectedScheduleDates = new Set(); // 선택된 요일 중 사용자가 해제한 날짜
  const renderHomeworkScheduleCalendar = () => {
    if (!homeworkScheduleCalendar || !homeworkStart || !homeworkEnd) return;
    
    const startDate = homeworkStart.value;
    const endDate = homeworkEnd.value;
    if (!startDate || !endDate) {
      homeworkScheduleCalendar.innerHTML = '<p style="text-align:center;color:var(--muted);padding:20px;">시작기한과 마감기한을 먼저 입력해주세요.</p>';
      homeworkDayCount.textContent = '0 DAY';
      return;
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (start > end) {
      homeworkScheduleCalendar.innerHTML = '<p style="text-align:center;color:var(--danger);padding:20px;">시작기한이 마감기한보다 늦습니다.</p>';
      homeworkDayCount.textContent = '0 DAY';
      return;
    }

    // 선택된 요일 가져오기
    const selectedDays = Array.from(homeworkForm.querySelectorAll('.weekday-chip[aria-pressed="true"]')).map(el => el.dataset.day);
    const dayMap = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 };
    const selectedWeekdays = selectedDays.map(day => dayMap[day]);

    // 시작일부터 마감일까지의 날짜 중 선택된 요일에 해당하는 날짜만 필터링
    const scheduleDates = new Set();
    const current = new Date(start);
    while (current <= end) {
      const weekday = current.getDay();
      if (selectedWeekdays.includes(weekday)) {
        const dateStr = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
        scheduleDates.add(dateStr);
      }
      current.setDate(current.getDate() + 1);
    }

    // 최종 선택된 날짜: 선택된 요일 날짜 - 해제된 날짜 + 사용자가 추가로 선택한 날짜
    const finalSelectedDates = new Set();
    scheduleDates.forEach(date => {
      if (!deselectedScheduleDates.has(date)) {
        finalSelectedDates.add(date);
      }
    });
    // 사용자가 추가로 선택한 날짜 (선택된 요일에 해당하지 않는 날짜)
    selectedScheduleDates.forEach(date => {
      if (!scheduleDates.has(date)) {
        finalSelectedDates.add(date);
      }
    });

    // 달력 그리기 - 시작월부터 마감월까지
    const firstDay = new Date(start.getFullYear(), start.getMonth(), 1);
    const lastCalendarDay = new Date(end.getFullYear(), end.getMonth() + 1, 0);
    
    let html = '<div class="homework-calendar-header">';
    ['일', '월', '화', '수', '목', '금', '토'].forEach(day => {
      html += `<div>${day}</div>`;
    });
    html += '</div><div class="homework-calendar-grid">';

    // 시작 월의 첫 날까지 빈칸
    for (let i = 0; i < firstDay.getDay(); i++) {
      html += '<div class="homework-calendar-day out-of-range"></div>';
    }

    // 시작기한 날짜 문자열
    const startDateStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    
    // 날짜 출력 - 시작월 1일부터 마감월 마지막일까지
    const currentDate = new Date(firstDay);
    
    while (currentDate <= lastCalendarDay) {
      const dateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
      const isInRange = currentDate >= start && currentDate <= end;
      const isSelected = finalSelectedDates.has(dateStr); // 최종 선택된 날짜
      const isStartDate = dateStr === startDateStr; // 시작기한 날짜

      let classes = 'homework-calendar-day';
      if (!isInRange) {
        classes += ' out-of-range';
      } else if (isSelected) {
        // 선택된 날짜는 주황색으로 표시
        classes += ' selected';
      }
      if (isStartDate) {
        // 시작기한 날짜는 별도 표시
        classes += ' start-date';
      }

      // 범위 내의 모든 날짜를 클릭 가능하게
      const clickable = isInRange ? 'style="cursor:pointer"' : '';
      const startLabel = isStartDate ? '<span class="start-label">시작</span>' : '';
      const dayNumber = currentDate.getDate();
      html += `<div class="${classes}" data-date="${dateStr}" ${clickable}><span class="day-number">${dayNumber}</span>${startLabel}</div>`;

      currentDate.setDate(currentDate.getDate() + 1);
    }

    html += '</div>';
    homeworkScheduleCalendar.innerHTML = html;

    // 클릭 이벤트 추가 - 범위 내의 모든 날짜 클릭 가능
    homeworkScheduleCalendar.querySelectorAll('.homework-calendar-day').forEach(dayEl => {
      const dateStr = dayEl.dataset.date;
      if (!dateStr || dayEl.classList.contains('out-of-range')) return;
      
      const dateObj = new Date(dateStr + 'T00:00:00');
      const isInRange = dateObj >= start && dateObj <= end;
      if (!isInRange) return;
      
      const isScheduledDay = scheduleDates.has(dateStr); // 선택된 요일에 해당하는 날짜
      const isCurrentlySelected = finalSelectedDates.has(dateStr); // 현재 선택된 상태
      
      dayEl.addEventListener('click', () => {
        if (isScheduledDay) {
          // 선택된 요일에 해당하는 날짜인 경우
          if (deselectedScheduleDates.has(dateStr)) {
            // 해제된 상태면 다시 선택
            deselectedScheduleDates.delete(dateStr);
            selectedScheduleDates.delete(dateStr); // 혹시 추가 선택으로 들어가 있었으면 제거
          } else {
            // 선택된 상태면 해제
            deselectedScheduleDates.add(dateStr);
          }
        } else {
          // 선택된 요일에 해당하지 않는 날짜인 경우
          if (selectedScheduleDates.has(dateStr)) {
            // 선택된 상태면 해제
            selectedScheduleDates.delete(dateStr);
          } else {
            // 선택되지 않은 상태면 선택
            selectedScheduleDates.add(dateStr);
            deselectedScheduleDates.delete(dateStr); // 혹시 해제 목록에 있었으면 제거
          }
        }
        // 달력 다시 렌더링하여 상태 반영 및 재분배 계산
        renderHomeworkScheduleCalendar();
        updateHomeworkPreview();
      });
    });

    updateHomeworkDayCount();
    updateHomeworkPreview();
  };

  // 숙제 분배 미리보기 업데이트
  const updateHomeworkPreview = () => {
    if (!homeworkScheduleCalendar || !homeworkStart || !homeworkEnd) return;
    
    const startDate = homeworkStart.value;
    const endDate = homeworkEnd.value;
    if (!startDate || !endDate) return;

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (start > end) return;

    // 선택된 요일 가져오기
    const selectedDays = Array.from(homeworkForm.querySelectorAll('.weekday-chip[aria-pressed="true"]')).map(el => el.dataset.day);
    const dayMap = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 };
    const selectedWeekdays = selectedDays.map(day => dayMap[day]);

    // 시작일부터 마감일까지의 날짜 중 선택된 요일에 해당하는 날짜만 필터링
    const scheduleDates = new Set();
    const current = new Date(start);
    while (current <= end) {
      const weekday = current.getDay();
      if (selectedWeekdays.includes(weekday)) {
        const dateStr = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
        scheduleDates.add(dateStr);
      }
      current.setDate(current.getDate() + 1);
    }

    // 최종 선택된 날짜 계산
    const finalSelectedDates = new Set();
    scheduleDates.forEach(date => {
      if (!deselectedScheduleDates.has(date)) {
        finalSelectedDates.add(date);
      }
    });
    selectedScheduleDates.forEach(date => {
      if (!scheduleDates.has(date)) {
        finalSelectedDates.add(date);
      }
    });

    // 숙제량 계산
    const type = homeworkTypeSwitch && homeworkTypeSwitch.checked ? 'problems' : 'pages';
    const getNum = (el) => (el && el.value !== '' ? Number(el.value) : null);
    
    let totalAmount = 0;
    let totalFrom, totalTo;
    if (type === 'pages') {
      totalFrom = getNum(pageStart);
      totalTo = getNum(pageEnd);
      if (totalFrom !== null && totalTo !== null) {
        totalAmount = totalTo - totalFrom + 1;
      } else if (totalFrom !== null) {
        totalAmount = totalFrom;
      } else if (totalTo !== null) {
        totalAmount = totalTo;
      }
    } else {
      totalFrom = getNum(probStart);
      totalTo = getNum(probEnd);
      if (totalFrom !== null && totalTo !== null) {
        totalAmount = totalTo - totalFrom + 1;
      } else if (totalFrom !== null) {
        totalAmount = totalFrom;
      } else if (totalTo !== null) {
        totalAmount = totalTo;
      }
    }

    if (totalAmount === 0 || finalSelectedDates.size === 0) {
      // 분배 정보 제거
      homeworkScheduleCalendar.querySelectorAll('.homework-calendar-day').forEach(dayEl => {
        const preview = dayEl.querySelector('.homework-preview');
        if (preview) preview.remove();
      });
      return;
    }

    // 날짜별 분배 계산
    const sortedDates = Array.from(finalSelectedDates).sort();
    const dayCount = sortedDates.length;
    const amountPerDay = Math.floor(totalAmount / dayCount);
    const remainder = totalAmount % dayCount;

    const distribution = {};
    let currentStart = totalFrom !== null ? totalFrom : 1;

    sortedDates.forEach((dateStr, index) => {
      const dailyAmount = amountPerDay + (index < remainder ? 1 : 0);
      if (dailyAmount > 0) {
        let rangeFrom, rangeTo;
        if (totalFrom !== null && totalTo !== null) {
          rangeFrom = currentStart;
          rangeTo = currentStart + dailyAmount - 1;
          if (rangeTo > totalTo) rangeTo = totalTo;
          currentStart = rangeTo + 1;
        } else if (totalFrom !== null) {
          rangeFrom = currentStart;
          rangeTo = currentStart + dailyAmount - 1;
          currentStart = rangeTo + 1;
        } else if (totalTo !== null) {
          rangeFrom = Math.max(1, totalTo - totalAmount + 1 + (index * amountPerDay));
          rangeTo = rangeFrom + dailyAmount - 1;
          if (rangeTo > totalTo) rangeTo = totalTo;
        } else {
          rangeFrom = 1;
          rangeTo = dailyAmount;
        }
        
        distribution[dateStr] = {
          from: rangeFrom,
          to: rangeTo,
          amount: dailyAmount
        };
      }
    });

    // 달력에 분배 정보 표시
    homeworkScheduleCalendar.querySelectorAll('.homework-calendar-day').forEach(dayEl => {
      const dateStr = dayEl.dataset.date;
      if (!dateStr) return;

      // 기존 미리보기 제거
      const existingPreview = dayEl.querySelector('.homework-preview');
      if (existingPreview) existingPreview.remove();

      // 분배 정보가 있으면 표시
      if (distribution[dateStr]) {
        const dist = distribution[dateStr];
        const preview = document.createElement('div');
        preview.className = 'homework-preview';
        
        if (dist.from !== null && dist.to !== null) {
          const unit = type === 'pages' ? 'p' : '번';
          preview.textContent = `${dist.from}${unit}~${dist.to}${unit}`;
        } else {
          const unit = type === 'pages' ? 'P' : '문제';
          preview.textContent = `${dist.amount}${unit}`;
        }
        
        dayEl.appendChild(preview);
      }
    });
  };

  const updateHomeworkDayCount = () => {
    if (homeworkDayCount) {
      const startDate = homeworkStart?.value;
      const endDate = homeworkEnd?.value;
      if (!startDate || !endDate) {
        homeworkDayCount.textContent = '0 DAY';
        return;
      }
      
      const start = new Date(startDate);
      const end = new Date(endDate);
      if (start > end) {
        homeworkDayCount.textContent = '0 DAY';
        return;
      }
      
      // 선택된 요일 가져오기
      const selectedDays = Array.from(homeworkForm?.querySelectorAll('.weekday-chip[aria-pressed="true"]') || []).map(el => el.dataset.day);
      const dayMap = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 };
      const selectedWeekdays = selectedDays.map(day => dayMap[day]);
      
      // 선택된 요일에 해당하는 날짜 계산
      const scheduleDates = new Set();
      const current = new Date(start);
      while (current <= end) {
        const weekday = current.getDay();
        if (selectedWeekdays.includes(weekday)) {
          const dateStr = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
          scheduleDates.add(dateStr);
        }
        current.setDate(current.getDate() + 1);
      }
      
      // 최종 선택된 날짜: 선택된 요일 날짜 - 해제된 날짜 + 사용자가 추가로 선택한 날짜
      const finalDates = new Set();
      scheduleDates.forEach(date => {
        if (!deselectedScheduleDates.has(date)) {
          finalDates.add(date);
        }
      });
      // 사용자가 추가로 선택한 날짜 (선택된 요일에 해당하지 않는 날짜)
      selectedScheduleDates.forEach(date => {
        if (!scheduleDates.has(date)) {
          finalDates.add(date);
        }
      });
      
      const count = finalDates.size;
      homeworkDayCount.textContent = `${count} DAY`;
    }
  };

  // 숙제 모달 열기/닫기
  const openHomeworkModal = () => {
    const t = new Date();
    const todayStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    if (homeworkStart) homeworkStart.value = todayStr;
    if (homeworkEnd) homeworkEnd.value = todayStr;
    if (startRefHint) startRefHint.textContent = '시작기한';
    if (homeworkName) homeworkName.value = '';
    if (homeworkPages) homeworkPages.value = '';
    if (homeworkTypeSwitch) homeworkTypeSwitch.checked = false; // 기본 페이지
    if (pagesLabel) pagesLabel.textContent = '숙제 페이지';
    if (typeText) typeText.textContent = '페이지';
    if (pagesRange) pagesRange.style.display = '';
    if (problemsRange) problemsRange.style.display = 'none';
    if (pageStart) pageStart.value = '';
    if (pageEnd) pageEnd.value = '';
    if (probStart) probStart.value = '';
    if (probEnd) probEnd.value = '';
    if (homeworkForm) homeworkForm.querySelectorAll('input[name="progressDays"]').forEach((el) => { el.checked = false; });
    selectedScheduleDates.clear();
    deselectedScheduleDates.clear();
    if (homeworkScheduleCalendar) {
      homeworkScheduleCalendar.innerHTML = '<p style="text-align:center;color:var(--muted);padding:20px;">시작기한과 마감기한을 먼저 입력해주세요.</p>';
    }
    updateHomeworkDayCount();
    renderHomeworkScheduleCalendar();
    updateHomeworkPreview();
    
    homeworkModal.classList.add('show');
    homeworkModal.setAttribute('aria-hidden', 'false');
    setTimeout(() => homeworkName && homeworkName.focus(), 0);
  };
  const closeHomeworkModal = () => {
    homeworkModal.classList.remove('show');
    homeworkModal.setAttribute('aria-hidden', 'true');
  };

  const renderEventList = () => {
    const events = loadEvents();
    const list = events[selectedDateKey] || [];
    eventList.innerHTML = '';
    
    // 일반 일정 표시
    list.forEach((event, idx) => {
      const li = document.createElement('li');
      li.className = 'event-item';
      if (event.completed) {
        li.classList.add('completed');
      }
      
      // 체크박스
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'event-checkbox';
      checkbox.checked = event.completed || false;
      checkbox.addEventListener('change', () => {
        const all = loadEvents();
        const arr = all[selectedDateKey] || [];
        arr[idx].completed = checkbox.checked;
        all[selectedDateKey] = arr;
        saveEvents(all);
        renderEventList();
        render();
      });
      
      const span = document.createElement('span');
      span.className = 'event-text';
      span.textContent = event.text || event; // 호환성
      
      const del = document.createElement('button');
      del.type = 'button';
      del.setAttribute('aria-label', '삭제');
      del.textContent = '삭제';
      del.addEventListener('click', () => {
        const all = loadEvents();
        const arr = all[selectedDateKey] || [];
        arr.splice(idx, 1);
        if (arr.length === 0) delete all[selectedDateKey];
        else all[selectedDateKey] = arr;
        saveEvents(all);
        renderEventList();
        render();
      });
      
      li.appendChild(checkbox);
      li.appendChild(span);
      li.appendChild(del);
      eventList.appendChild(li);
    });
    
    // 숙제 표시
    if (selectedDateKey) {
      const homeworks = loadHomeworks();
      homeworks.forEach((homework, hwIdx) => {
        if (homework.distribution && homework.distribution[selectedDateKey]) {
          const dist = homework.distribution[selectedDateKey];
          const isOldFormat = typeof dist === 'number';
          
          // 완료 상태 확인
          const completedDates = homework.completedDates || [];
          const completedSet = Array.isArray(completedDates) ? new Set(completedDates) : completedDates;
          const isCompleted = completedSet.has(selectedDateKey);
          
          const li = document.createElement('li');
          li.className = 'event-item homework-item';
          if (isCompleted) {
            li.classList.add('completed');
          }
          
          // 체크박스 추가
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.className = 'event-checkbox';
          checkbox.checked = isCompleted;
          checkbox.addEventListener('change', () => {
            const allHomeworks = loadHomeworks();
            const hw = allHomeworks.find(h => h.id === homework.id);
            if (hw) {
              if (!hw.completedDates) {
                hw.completedDates = [];
              } else if (!Array.isArray(hw.completedDates)) {
                hw.completedDates = Array.from(hw.completedDates);
              }
              
              if (checkbox.checked) {
                if (!hw.completedDates.includes(selectedDateKey)) {
                  hw.completedDates.push(selectedDateKey);
                }
              } else {
                hw.completedDates = hw.completedDates.filter(d => d !== selectedDateKey);
              }
              
              saveHomeworks(allHomeworks);
              renderEventList();
              render();
            }
          });
          
          const span = document.createElement('span');
          span.className = 'event-text';
          
          // 범위가 있으면 범위로 표시, 없으면 개수로 표시 (기존 데이터 호환)
          if (!isOldFormat && dist.from !== null && dist.to !== null) {
            const unit = homework.type === 'pages' ? 'p' : '번';
            span.textContent = `${homework.name}: ${dist.from}${unit}~${dist.to}${unit}`;
          } else {
            const amount = isOldFormat ? dist : dist.amount;
            const unit = homework.type === 'pages' ? 'P' : '문제';
            span.textContent = `${homework.name}: ${amount}${unit}`;
          }
          
          // 삭제 버튼 추가
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.setAttribute('aria-label', '삭제');
          delBtn.textContent = '삭제';
          delBtn.className = 'homework-delete-btn';
          delBtn.addEventListener('click', () => {
            // 해당 날짜의 숙제 삭제 및 재분배
            deleteHomeworkDate(homework.id, selectedDateKey);
            renderEventList();
            render();
          });
          
          li.appendChild(checkbox);
          li.appendChild(span);
          li.appendChild(delBtn);
          eventList.appendChild(li);
        }
      });
    }
  };

  // 달력 데이터 구성
  const buildMonthDays = (year, monthIndex) => {
    const first = new Date(year, monthIndex, 1);
    const last = new Date(year, monthIndex + 1, 0);
    const numDays = last.getDate();
    const startWeekday = first.getDay(); // 0=Sun

    const days = [];
    // 이전 달 채우기
    for (let i = 0; i < startWeekday; i++) {
      const d = new Date(year, monthIndex, -i);
      days.push({ y: d.getFullYear(), m: d.getMonth(), d: d.getDate(), inCurrent: false });
    }
    days.reverse();
    // 현재 달
    for (let day = 1; day <= numDays; day++) days.push({ y: year, m: monthIndex, d: day, inCurrent: true });
    // 다음 달(6행 고정)
    while (days.length % 7 !== 0 || days.length < 42) {
      const nextIndex = days.length - startWeekday + 1;
      const d = new Date(year, monthIndex, nextIndex);
      days.push({ y: d.getFullYear(), m: d.getMonth(), d: d.getDate(), inCurrent: false });
    }
    return days;
  };

  // 렌더링
  const render = () => {
    const monthName = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' }).format(new Date(viewYear, viewMonth, 1));
    currentMonthLabel.textContent = monthName;

    const days = buildMonthDays(viewYear, viewMonth);
    const today = todayYmd();
    const events = loadEvents();

    dateGrid.innerHTML = '';
    days.forEach(({ y, m, d, inCurrent }) => {
      const ymd = ymdOf(y, m, d);
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('tabindex', '-1');
      if (!inCurrent) cell.classList.add('not-current');

      const header = document.createElement('div');
      header.className = 'date-label';
      const num = document.createElement('div');
      num.className = 'date-num';
      num.textContent = String(d);
      if (ymd === today) num.classList.add('today');
      const addBtn = document.createElement('button');
      addBtn.className = 'icon-btn';
      addBtn.textContent = '+';
      addBtn.setAttribute('aria-label', '일정 추가');
      addBtn.addEventListener('click', (e) => { e.stopPropagation(); openModal(ymd); });
      header.appendChild(num);
      header.appendChild(addBtn);

      const eventsWrap = document.createElement('div');
      eventsWrap.className = 'events';
      
      // 일반 일정 이벤트 수집 (숙제 이벤트 제외)
      const eventList = events[ymd] || [];
      const eventPills = eventList
        .filter(event => {
          // homeworkId가 있는 이벤트는 숙제이므로 제외
          if (typeof event === 'string') return true;
          return !event.homeworkId;
        })
        .map(event => ({
          type: 'event',
          text: typeof event === 'string' ? event : event.text,
          completed: event.completed || false
        }));
      
      // 숙제 데이터 로드 및 수집
      const homeworks = loadHomeworks();
      const homeworkPills = homeworks
        .filter(hw => hw.distribution && hw.distribution[ymd])
        .map(homework => {
          const dist = homework.distribution[ymd];
          // 기존 형식(숫자)과 새 형식(객체) 모두 지원
          const isOldFormat = typeof dist === 'number';
          
          // 완료 상태 확인
          const completedDates = homework.completedDates || [];
          const completedSet = Array.isArray(completedDates) ? new Set(completedDates) : completedDates;
          const isCompleted = completedSet.has(ymd);
          
          return {
            type: 'homework',
            name: homework.name,
            amount: isOldFormat ? dist : dist.amount,
            range: isOldFormat ? null : { from: dist.from, to: dist.to },
            homeworkType: homework.type,
            homeworkId: homework.id,
            homeworkDate: ymd,
            completed: isCompleted
          };
        });
      
      // 모든 이벤트 결합 (일반 이벤트 + 숙제)
      const allItems = [...eventPills, ...homeworkPills];
      const itemsToShow = allItems.slice(0, 3);
      
      // 이벤트 표시
      itemsToShow.forEach((item) => {
        if (item.type === 'event') {
          const pill = document.createElement('div');
          pill.className = 'event-pill';
          pill.textContent = item.text;
          pill.title = item.text;
          if (item.completed) {
            pill.classList.add('completed');
          }
          pill.addEventListener('click', () => openModal(ymd));
          eventsWrap.appendChild(pill);
        } else if (item.type === 'homework') {
          const homeworkPill = document.createElement('div');
          homeworkPill.className = 'event-pill homework-pill';
          if (item.completed) {
            homeworkPill.classList.add('completed');
          }
          
          // 체크박스 추가
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.className = 'homework-pill-checkbox';
          checkbox.checked = item.completed || false;
          checkbox.addEventListener('click', (e) => {
            e.stopPropagation(); // 모달 열기 방지
            const allHomeworks = loadHomeworks();
            const hw = allHomeworks.find(h => h.id === item.homeworkId);
            if (hw) {
              if (!hw.completedDates) {
                hw.completedDates = [];
              } else if (!Array.isArray(hw.completedDates)) {
                hw.completedDates = Array.from(hw.completedDates);
              }
              
              if (checkbox.checked) {
                if (!hw.completedDates.includes(item.homeworkDate)) {
                  hw.completedDates.push(item.homeworkDate);
                }
              } else {
                hw.completedDates = hw.completedDates.filter(d => d !== item.homeworkDate);
              }
              
              saveHomeworks(allHomeworks);
              render();
            }
          });
          
          // 범위가 있으면 범위로 표시, 없으면 개수로 표시 (기존 데이터 호환)
          let amountText;
          if (item.range && item.range.from !== null && item.range.to !== null) {
            // 범위 표시: 예) "수학: 10p~15p" 또는 "수학: 1번~5번"
            const unit = item.homeworkType === 'pages' ? 'p' : '번';
            amountText = `${item.name}: ${item.range.from}${unit}~${item.range.to}${unit}`;
          } else {
            // 기존 형식 (개수만 표시)
            amountText = item.homeworkType === 'pages' 
              ? `${item.name}: ${item.amount}P`
              : `${item.name}: ${item.amount}문제`;
          }
          
          const textSpan = document.createElement('span');
          textSpan.textContent = amountText;
          
          // 툴팁도 범위로 표시
          let tooltipText;
          if (item.range && item.range.from !== null && item.range.to !== null) {
            const unit = item.homeworkType === 'pages' ? '페이지' : '문제';
            tooltipText = `${item.name} - ${item.range.from}${unit}~${item.range.to}${unit}`;
          } else {
            tooltipText = `${item.name} - ${item.homeworkType === 'pages' ? `${item.amount}페이지` : `${item.amount}문제`}`;
          }
          homeworkPill.title = tooltipText;
          
          homeworkPill.appendChild(checkbox);
          homeworkPill.appendChild(textSpan);
          homeworkPill.addEventListener('click', (e) => {
            if (e.target !== checkbox) {
              openModal(ymd);
            }
          });
          eventsWrap.appendChild(homeworkPill);
        }
      });
      
      // 3개를 초과하면 더보기 표시
      if (allItems.length > 3) {
        const more = document.createElement('div');
        more.className = 'event-pill';
        more.textContent = `+${allItems.length - 3} 더보기`;
        more.addEventListener('click', () => openModal(ymd));
        eventsWrap.appendChild(more);
      }

      cell.appendChild(header);
      cell.appendChild(eventsWrap);
      cell.addEventListener('click', () => openModal(ymd));
      dateGrid.appendChild(cell);
    });
  };

  // 이벤트 바인딩
  prevBtn.addEventListener('click', () => {
    const d = new Date(viewYear, viewMonth - 1, 1);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    render();
  });
  nextBtn.addEventListener('click', () => {
    const d = new Date(viewYear, viewMonth + 1, 1);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    render();
  });
  todayBtn.addEventListener('click', () => {
    const t = new Date();
    viewYear = t.getFullYear();
    viewMonth = t.getMonth();
    render();
  });
  darkToggle.addEventListener('change', (e) => setTheme(e.target.checked ? 'dark' : 'light'));

  // 숙제 입력하기: 전용 모달 열기
  if (addHomeworkBtn) {
    addHomeworkBtn.addEventListener('click', () => {
      if (homeworkModal) openHomeworkModal();
    });
  }

  // 숙제 모달 닫기 및 백드롭
  if (homeworkModal) {
    const hwBackdrop = homeworkModal.querySelector('.modal-backdrop');
    if (hwBackdrop) hwBackdrop.addEventListener('click', closeHomeworkModal);
  }
  if (closeHomeworkModalBtn) closeHomeworkModalBtn.addEventListener('click', closeHomeworkModal);

  modalBackdrop.addEventListener('click', closeModal);
  closeModalBtn.addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal.classList.contains('show')) closeModal(); });

  eventForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = eventInput.value.trim();
    if (!title || !selectedDateKey) return;
    const events = loadEvents();
    const list = events[selectedDateKey] || [];
    list.push({ text: title, completed: false });
    events[selectedDateKey] = list;
    saveEvents(events);
    eventInput.value = '';
    renderEventList();
    render();
  });

  // 숙제 저장 (로컬스토리지)
  const HW_KEY = 'calendar.homeworks.v2';
  const loadHomeworks = () => {
    try {
      const raw = localStorage.getItem(HW_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  };
  const saveHomeworks = (list) => {
    localStorage.setItem(HW_KEY, JSON.stringify(list));
    // storage 이벤트 트리거 (다른 탭/페이지에서 업데이트 반영)
    window.dispatchEvent(new StorageEvent('storage', {
      key: HW_KEY,
      newValue: JSON.stringify(list),
      storageArea: localStorage
    }));
  };

  // 숙제 날짜 삭제 및 재분배
  const deleteHomeworkDate = (homeworkId, dateToDelete) => {
    const homeworks = loadHomeworks();
    const homework = homeworks.find(hw => hw.id === homeworkId);
    if (!homework || !homework.distribution || !homework.distribution[dateToDelete]) return;

    // 삭제할 날짜의 분배량 저장
    const deletedDist = homework.distribution[dateToDelete];
    const deletedAmount = typeof deletedDist === 'number' ? deletedDist : deletedDist.amount;

    // 해당 날짜를 distribution에서 제거
    delete homework.distribution[dateToDelete];
    
    // selectedDates에서도 제거
    if (homework.selectedDates) {
      homework.selectedDates = homework.selectedDates.filter(d => d !== dateToDelete);
    }

    // calendar.events.v1에서도 해당 일정 제거
    const events = loadEvents();
    if (events[dateToDelete]) {
      events[dateToDelete] = events[dateToDelete].filter(e => {
        if (typeof e === 'string') return true;
        return !(e.homeworkId === homeworkId && e.homeworkDate === dateToDelete);
      });
      if (events[dateToDelete].length === 0) {
        delete events[dateToDelete];
      }
    }
    saveEvents(events);

    // 남은 날짜들로 재분배
    const remainingDates = Object.keys(homework.distribution).sort();
    if (remainingDates.length === 0) {
      // 남은 날짜가 없으면 숙제 전체 삭제
      const updatedHomeworks = homeworks.filter(hw => hw.id !== homeworkId);
      saveHomeworks(updatedHomeworks);
      return;
    }

    // 전체 범위 정보 가져오기
    const totalFrom = homework.amount?.from;
    const totalTo = homework.amount?.to;
    const type = homework.type;

    // 현재 분배된 총량 계산
    let currentTotal = 0;
    remainingDates.forEach(dateStr => {
      const dist = homework.distribution[dateStr];
      if (typeof dist === 'number') {
        currentTotal += dist;
      } else {
        currentTotal += dist.amount || 0;
      }
    });

    // 삭제된 양을 남은 날짜들에 재분배
    const dayCount = remainingDates.length;
    const amountPerDay = Math.floor(deletedAmount / dayCount);
    const remainder = deletedAmount % dayCount;

    // 재분배 계산
    let currentStart = totalFrom !== null ? totalFrom : 1;
    
    // 먼저 현재 분배된 범위의 끝을 찾기
    remainingDates.forEach(dateStr => {
      const dist = homework.distribution[dateStr];
      if (dist && typeof dist !== 'number' && dist.to !== null) {
        if (dist.to >= currentStart) {
          currentStart = dist.to + 1;
        }
      }
    });

    // 재분배 실행
    remainingDates.forEach((dateStr, index) => {
      const additionalAmount = amountPerDay + (index < remainder ? 1 : 0);
      const dist = homework.distribution[dateStr];
      
      if (typeof dist === 'number') {
        // 기존 형식: 숫자만 증가
        homework.distribution[dateStr] = dist + additionalAmount;
      } else {
        // 새 형식: 범위 확장
        let rangeFrom = dist.from;
        let rangeTo = dist.to;
        
        if (totalFrom !== null && totalTo !== null) {
          // 범위가 있는 경우
          rangeTo = currentStart + (dist.amount || 0) + additionalAmount - 1;
          if (rangeTo > totalTo) rangeTo = totalTo;
          currentStart = rangeTo + 1;
        } else {
          // 범위가 없는 경우
          rangeTo = (rangeTo || rangeFrom) + additionalAmount;
        }
        
        homework.distribution[dateStr] = {
          from: rangeFrom,
          to: rangeTo,
          amount: (dist.amount || 0) + additionalAmount
        };
      }

      // calendar.events.v1 업데이트
      const eventList = events[dateStr] || [];
      const eventIndex = eventList.findIndex(e => {
        if (typeof e === 'string') return false;
        return e.homeworkId === homeworkId && e.homeworkDate === dateStr;
      });
      
      if (eventIndex >= 0) {
        // 기존 이벤트 업데이트
        const dist = homework.distribution[dateStr];
        let eventText;
        if (typeof dist === 'number') {
          const unit = type === 'pages' ? 'P' : '문제';
          eventText = `${homework.name}: ${dist}${unit}`;
        } else if (dist.from !== null && dist.to !== null) {
          const unit = type === 'pages' ? 'p' : '번';
          eventText = `${homework.name}: ${dist.from}${unit}~${dist.to}${unit}`;
        } else {
          const unit = type === 'pages' ? 'P' : '문제';
          eventText = `${homework.name}: ${dist.amount}${unit}`;
        }
        eventList[eventIndex].text = eventText;
        events[dateStr] = eventList;
      }
    });

    saveEvents(events);
    saveHomeworks(homeworks);
  };

  if (homeworkForm) {
    // 시작기한 변경 시 마감기한 힌트 업데이트 및 달력 업데이트
    if (homeworkStart) {
      const updateStartHint = () => {
        if (startRefHint && homeworkStart && homeworkStart.value) {
          startRefHint.textContent = `시작기한: ${homeworkStart.value}`;
        }
        renderHomeworkScheduleCalendar();
        updateHomeworkPreview();
      };
      homeworkStart.addEventListener('change', updateStartHint);
      homeworkStart.addEventListener('input', updateStartHint);
      updateStartHint();
    }
    
    // 마감기한 변경 시 달력 업데이트
    if (homeworkEnd) {
      homeworkEnd.addEventListener('change', () => {
        renderHomeworkScheduleCalendar();
        updateHomeworkPreview();
      });
      homeworkEnd.addEventListener('input', () => {
        renderHomeworkScheduleCalendar();
        updateHomeworkPreview();
      });
    }

    homeworkForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = homeworkName.value.trim();
      const start = homeworkStart.value;
      const end = homeworkEnd.value;
      const type = homeworkTypeSwitch && homeworkTypeSwitch.checked ? 'problems' : 'pages';
      const days = Array.from(homeworkForm.querySelectorAll('.weekday-chip[aria-pressed="true"]')).map((el) => el.dataset.day);
      if (!name || !start || !end) return;

      // 유틸: 오류 마크 표시/제거
      const showErrorMark = (inputEl) => {
        if (!inputEl) return;
        const wrapper = inputEl.closest('.inline-suffix, .stacked') || inputEl.parentElement;
        if (!wrapper) return;
        if (!wrapper.querySelector('.error-mark')) {
          const mark = document.createElement('span');
          mark.className = 'error-mark';
          mark.textContent = '!';
          // wrapper 위에 배치되도록 앞에 삽입
          if (wrapper.parentElement) wrapper.parentElement.insertBefore(mark, wrapper);
        }
      };
      const clearAllErrorMarks = () => {
        document.querySelectorAll('.error-mark').forEach((el) => el.remove());
      };

      // 날짜 검증: 시작 > 마감이면 오류
      if (new Date(start) > new Date(end)) {
        // start, end는 문자열이므로 그대로 사용
        alert('잘못된 선택입니다');
        clearAllErrorMarks();
        showErrorMark(homeworkStart);
        showErrorMark(homeworkEnd);
        // 특정 필드만 다시 작성하도록 임시 제한
        const restrictEdits = (allowedIds) => {
          const controls = homeworkForm.querySelectorAll('input, select, textarea, button[type="submit"]');
          controls.forEach((el) => {
            const isAllowed = allowedIds.includes(el.id);
            if (!el.classList.contains('weekday-chip')) el.disabled = !isAllowed;
          });
          const clear = () => {
            controls.forEach((el) => { if (!el.classList.contains('weekday-chip')) el.disabled = false; });
            clearAllErrorMarks();
          };
          allowedIds.forEach((id) => {
            const el = document.getElementById(id);
            if (el) {
              try { el.focus(); if (typeof el.select === 'function') el.select(); } catch {}
              el.addEventListener('input', clear, { once: true });
              el.addEventListener('change', clear, { once: true });
            }
          });
        };
        restrictEdits(['homeworkStart', 'homeworkEnd']);
        return;
      }

      // 범위 검증 (페이지/문제수)
      const getNum = (el) => (el && el.value !== '' ? Number(el.value) : null);
      if (type === 'pages') {
        const from = getNum(pageStart);
        const to = getNum(pageEnd);
        // 둘 다 미입력 시
        if (from === null && to === null) {
          alert('숙제량을 입력해주세요');
          clearAllErrorMarks();
          showErrorMark(pageStart);
          showErrorMark(pageEnd);
          const restrictEdits = (allowedIds) => {
            const controls = homeworkForm.querySelectorAll('input, select, textarea, button[type="submit"]');
            controls.forEach((el) => {
              const isAllowed = allowedIds.includes(el.id);
              if (!el.classList.contains('weekday-chip')) el.disabled = !isAllowed;
            });
            const clear = () => {
              controls.forEach((el) => { if (!el.classList.contains('weekday-chip')) el.disabled = false; });
              clearAllErrorMarks();
            };
            allowedIds.forEach((id) => {
              const el = document.getElementById(id);
              if (el) {
                try { el.focus(); if (typeof el.select === 'function') el.select(); } catch {}
                el.addEventListener('input', clear, { once: true });
                el.addEventListener('change', clear, { once: true });
              }
            });
          };
        restrictEdits(['homeworkPageStart', 'homeworkPageEnd']);
        return;
        }
        if (from !== null && to !== null && to < from) {
          alert('잘못된 선택입니다');
          clearAllErrorMarks();
          showErrorMark(pageStart);
          showErrorMark(pageEnd);
          const restrictEdits = (allowedIds) => {
            const controls = homeworkForm.querySelectorAll('input, select, textarea, button[type="submit"]');
            controls.forEach((el) => {
              const isAllowed = allowedIds.includes(el.id);
              if (!el.classList.contains('weekday-chip')) el.disabled = !isAllowed;
            });
            const clear = () => {
              controls.forEach((el) => { if (!el.classList.contains('weekday-chip')) el.disabled = false; });
              clearAllErrorMarks();
            };
            allowedIds.forEach((id) => {
              const el = document.getElementById(id);
              if (el) {
                try { el.focus(); if (typeof el.select === 'function') el.select(); } catch {}
                el.addEventListener('input', clear, { once: true });
                el.addEventListener('change', clear, { once: true });
              }
            });
          };
          restrictEdits(['homeworkPageStart', 'homeworkPageEnd']);
          return;
        }
      } else {
        const from = getNum(probStart);
        const to = getNum(probEnd);
        if (from === null && to === null) {
          alert('숙제량을 입력해주세요');
          clearAllErrorMarks();
          showErrorMark(probStart);
          showErrorMark(probEnd);
          const restrictEdits = (allowedIds) => {
            const controls = homeworkForm.querySelectorAll('input, select, textarea, button[type="submit"]');
            controls.forEach((el) => {
              const isAllowed = allowedIds.includes(el.id);
              if (!el.classList.contains('weekday-chip')) el.disabled = !isAllowed;
            });
            const clear = () => {
              controls.forEach((el) => { if (!el.classList.contains('weekday-chip')) el.disabled = false; });
              clearAllErrorMarks();
            };
            allowedIds.forEach((id) => {
              const el = document.getElementById(id);
              if (el) {
                try { el.focus(); if (typeof el.select === 'function') el.select(); } catch {}
                el.addEventListener('input', clear, { once: true });
                el.addEventListener('change', clear, { once: true });
              }
            });
          };
          restrictEdits(['homeworkProblemStart', 'homeworkProblemEnd']);
          return;
        }
        if (from !== null && to !== null && to < from) {
          alert('잘못된 선택입니다');
          clearAllErrorMarks();
          showErrorMark(probStart);
          showErrorMark(probEnd);
          const restrictEdits = (allowedIds) => {
            const controls = homeworkForm.querySelectorAll('input, select, textarea, button[type="submit"]');
            controls.forEach((el) => {
              const isAllowed = allowedIds.includes(el.id);
              if (!el.classList.contains('weekday-chip')) el.disabled = !isAllowed;
            });
            const clear = () => {
              controls.forEach((el) => { if (!el.classList.contains('weekday-chip')) el.disabled = false; });
              clearAllErrorMarks();
            };
            allowedIds.forEach((id) => {
              const el = document.getElementById(id);
              if (el) {
                try { el.focus(); if (typeof el.select === 'function') el.select(); } catch {}
                el.addEventListener('input', clear, { once: true });
                el.addEventListener('change', clear, { once: true });
              }
            });
          };
          restrictEdits(['homeworkProblemStart', 'homeworkProblemEnd']);
          return;
        }
      }

      // 3) 진행일 선택 확인은 제거 (요일 선택은 선택사항)
      
      // 4) 숙제 진행예정일 선택 확인
      const startDateStr = homeworkStart.value;
      const endDateStr = homeworkEnd.value;
      const startDateObj = new Date(startDateStr);
      const endDateObj = new Date(endDateStr);
      
      // 선택된 요일 가져오기
      const selectedDays = Array.from(homeworkForm.querySelectorAll('.weekday-chip[aria-pressed="true"]')).map(el => el.dataset.day);
      const dayMap = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 };
      const selectedWeekdays = selectedDays.map(day => dayMap[day]);
      
      // 선택된 요일에 해당하는 날짜 계산
      const scheduleDates = new Set();
      const currentDate = new Date(startDateObj);
      while (currentDate <= endDateObj) {
        const weekday = currentDate.getDay();
        if (selectedWeekdays.includes(weekday)) {
          const dateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
          scheduleDates.add(dateStr);
        }
        currentDate.setDate(currentDate.getDate() + 1);
      }
      
      // 최종 선택된 날짜 계산
      const finalDates = new Set();
      scheduleDates.forEach(date => {
        if (!deselectedScheduleDates.has(date)) {
          finalDates.add(date);
        }
      });
      selectedScheduleDates.forEach(date => {
        if (!scheduleDates.has(date)) {
          finalDates.add(date);
        }
      });
      
      // 숙제 진행예정일이 없으면 저장하지 않음
      if (finalDates.size === 0) {
        alert('숙제 진행예정일을 선택해주세요');
        // 숙제 진행예정일 달력으로 스크롤
        if (homeworkScheduleCalendar) {
          homeworkScheduleCalendar.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
      
      // 숙제량 계산 (전체 값)
      let totalAmount = 0;
      if (type === 'pages') {
        const from = getNum(pageStart);
        const to = getNum(pageEnd);
        if (from !== null && to !== null) {
          totalAmount = to - from + 1; // 범위: 예) 12P~27P = 16페이지
        } else if (from !== null) {
          totalAmount = from; // 시작값만 있는 경우
        } else if (to !== null) {
          totalAmount = to; // 끝값만 있는 경우
        }
      } else {
        const from = getNum(probStart);
        const to = getNum(probEnd);
        if (from !== null && to !== null) {
          totalAmount = to - from + 1; // 범위: 예) 1번~30번 = 30문제
        } else if (from !== null) {
          totalAmount = from;
        } else if (to !== null) {
          totalAmount = to;
        }
      }
      
      // 숙제량이 0이면 분할하지 않음
      if (totalAmount === 0) {
        totalAmount = 1; // 최소 1로 설정
      }
      
      // 날짜별 숙제량 분할 (DAY 수로 나눔) - 페이지 범위로 저장
      const sortedDates = Array.from(finalDates).sort();
      const dayCount = sortedDates.length;
      
      const amountPerDay = Math.floor(totalAmount / dayCount);
      const remainder = totalAmount % dayCount;
      
      // 전체 범위 가져오기
      let totalFrom, totalTo;
      if (type === 'pages') {
        totalFrom = getNum(pageStart);
        totalTo = getNum(pageEnd);
      } else {
        totalFrom = getNum(probStart);
        totalTo = getNum(probEnd);
      }
      
      const homeworkDistribution = {};
      let currentStart = totalFrom !== null ? totalFrom : 1;
      
      sortedDates.forEach((dateStr, index) => {
        // 나머지는 앞의 날짜들에 1씩 추가 분배
        const dailyAmount = amountPerDay + (index < remainder ? 1 : 0);
        if (dailyAmount > 0) {
          // 범위 계산
          let rangeFrom, rangeTo;
          if (totalFrom !== null && totalTo !== null) {
            // 범위가 있는 경우: 시작부터 순차적으로 분배
            rangeFrom = currentStart;
            rangeTo = currentStart + dailyAmount - 1;
            // 전체 범위를 넘지 않도록 제한
            if (rangeTo > totalTo) rangeTo = totalTo;
            currentStart = rangeTo + 1;
          } else if (totalFrom !== null) {
            // 시작값만 있는 경우
            rangeFrom = currentStart;
            rangeTo = currentStart + dailyAmount - 1;
            currentStart = rangeTo + 1;
          } else if (totalTo !== null) {
            // 끝값만 있는 경우
            rangeFrom = Math.max(1, totalTo - totalAmount + 1 + (index * amountPerDay));
            rangeTo = rangeFrom + dailyAmount - 1;
            if (rangeTo > totalTo) rangeTo = totalTo;
          } else {
            // 둘 다 없는 경우 (이론적으로는 발생하지 않음)
            rangeFrom = 1;
            rangeTo = dailyAmount;
          }
          
          homeworkDistribution[dateStr] = {
            from: rangeFrom,
            to: rangeTo,
            amount: dailyAmount // 호환성을 위해 개수도 저장
          };
        }
      });
      
      const list = loadHomeworks();
      const payload = { 
        id: Date.now(), 
        name, 
        start: startDateStr, 
        end: endDateStr, 
        type, 
        days,
        totalAmount,
        distribution: homeworkDistribution,
        selectedDates: Array.from(finalDates)
      };
      if (type === 'pages') {
        payload.amount = { from: pageStart && pageStart.value ? Number(pageStart.value) : null, to: pageEnd && pageEnd.value ? Number(pageEnd.value) : null };
      } else {
        payload.amount = { from: probStart && probStart.value ? Number(probStart.value) : null, to: probEnd && probEnd.value ? Number(probEnd.value) : null };
      }
      list.push(payload);
      saveHomeworks(list);
      
      closeHomeworkModal();
      render(); // 달력1 다시 렌더링
    });
  }

  // 타입 스위치 라벨/placeholder 동기화
  if (homeworkTypeSwitch) {
    const syncType = () => {
      const isProblems = homeworkTypeSwitch.checked;
      if (pagesLabel) pagesLabel.textContent = isProblems ? '문제 수/범위' : '숙제 페이지';
      if (typeText) typeText.textContent = isProblems ? '문제수' : '페이지';
      if (pagesRange) pagesRange.style.display = isProblems ? 'none' : '';
      if (problemsRange) problemsRange.style.display = isProblems ? '' : 'none';
    };
    homeworkTypeSwitch.addEventListener('change', syncType);
    syncType();
  }

  // 요일 칩 토글
  if (homeworkForm) {
    homeworkForm.querySelectorAll('.weekday-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pressed = btn.getAttribute('aria-pressed') === 'true';
        btn.setAttribute('aria-pressed', String(!pressed));
        // 요일 변경 시 달력 업데이트
        renderHomeworkScheduleCalendar();
        updateHomeworkPreview();
      });
    });
  }

  // 페이지/문제수 입력 시 미리보기 업데이트
  if (pageStart) {
    pageStart.addEventListener('input', updateHomeworkPreview);
    pageStart.addEventListener('change', updateHomeworkPreview);
  }
  if (pageEnd) {
    pageEnd.addEventListener('input', updateHomeworkPreview);
    pageEnd.addEventListener('change', updateHomeworkPreview);
  }
  if (probStart) {
    probStart.addEventListener('input', updateHomeworkPreview);
    probStart.addEventListener('change', updateHomeworkPreview);
  }
  if (probEnd) {
    probEnd.addEventListener('input', updateHomeworkPreview);
    probEnd.addEventListener('change', updateHomeworkPreview);
  }
  if (homeworkTypeSwitch) {
    homeworkTypeSwitch.addEventListener('change', () => {
      setTimeout(updateHomeworkPreview, 0);
    });
  }

  // 기존에 저장된 숙제 이벤트 정리 (한 번만 실행)
  const cleanupHomeworkEvents = () => {
    const events = loadEvents();
    let hasChanges = false;
    for (const [date, eventList] of Object.entries(events)) {
      if (Array.isArray(eventList)) {
        const filtered = eventList.filter(event => {
          if (typeof event === 'string') return true;
          return !event.homeworkId;
        });
        if (filtered.length !== eventList.length) {
          if (filtered.length === 0) {
            delete events[date];
          } else {
            events[date] = filtered;
          }
          hasChanges = true;
        }
      }
    }
    if (hasChanges) {
      saveEvents(events);
    }
  };
  
  // 초기화 시 한 번만 정리
  cleanupHomeworkEvents();

  // storage 이벤트 리스너 (다른 탭/페이지에서 숙제 변경 시 자동 업데이트)
  window.addEventListener('storage', (e) => {
    if (e.key === HW_KEY) {
      render();
      if (selectedDateKey) {
        renderEventList();
      }
    }
  });

  // 같은 탭에서 localStorage 변경 감지 (체크박스 동기화)
  let lastHomeworks = JSON.stringify(loadHomeworks());
  setInterval(() => {
    const currentHomeworks = JSON.stringify(loadHomeworks());
    if (currentHomeworks !== lastHomeworks) {
      lastHomeworks = currentHomeworks;
      render();
      if (selectedDateKey) {
        renderEventList();
      }
    }
  }, 500); // 0.5초마다 체크

  // 초기화
  initTheme();
  const now = new Date();
  viewYear = now.getFullYear();
  viewMonth = now.getMonth();
  render();
})();


