'use strict';

/* global moment, BootstrapDialog, gtag */

// eslint-disable-next-line no-unused-vars
var CourseCalendar = (function () {
    function CourseCalendar(element, options) {
        this.element = element;
        this.courseManager = options.courseManager;
        this.colorGenerator = options.colorGenerator;
        this.readonly = options.readonly;
        this.firestoreDb = options.firestoreDb || null;
        this.onCourseHoverIn = options.onCourseHoverIn;
        this.onCourseHoverOut = options.onCourseHoverOut;
        this.onCourseConflictedStatusChanged = options.onCourseConflictedStatusChanged;
        this.onLessonTypesHidden = options.onLessonTypesHidden;
        this.onLessonSelected = options.onLessonSelected;
        this.onLessonUnselected = options.onLessonUnselected;
        this.onCustomEventAdded = options.onCustomEventAdded;
        this.onCustomEventUpdated = options.onCustomEventUpdated;
        this.onCustomEventRemoved = options.onCustomEventRemoved;
        this.onAvailableSlotHoverIn = options.onAvailableSlotHoverIn;
        this.onAvailableSlotHoverOut = options.onAvailableSlotHoverOut;
        this.eventFriendCounts = {};
        this.showAvailableSlots = false;

        var that = this;

        element.addClass('course-calendar').fullCalendar({
            defaultDate: '2017-01-01',
            editable: false,
            //eventLimit: true, // allow "more" link when too many events
            defaultView: 'agendaWeek',
            header: false,
            allDaySlot: false,
            minTime: '08:30:00',
            maxTime: '18:30:00',
            height: 'auto',
            contentHeight: 'auto',
            columnFormat: 'dddd',
            locale: 'he',
            slotEventOverlap: false,
            displayEventTime: false,
            selectable: !that.readonly,
            selectHelper: true,
            selectOverlap: true,
            select: onSelect.bind(that),
            eventDrop: onCustomEventMoveResize.bind(that),
            eventResize: onCustomEventMoveResize.bind(that),
            eventClick: onEventClick.bind(that),
            eventMouseover: onEventMouseover.bind(that),
            eventMouseout: onEventMouseout.bind(that),
            eventAfterRender: afterEventRender.bind(that),
            windowResize: onWindowResize.bind(that)
        }).fullCalendar('option', {
            // Set afterwards as a bug workaround.
            // https://github.com/fullcalendar/fullcalendar/issues/4102
            hiddenDays: [5, 6]
        });

        element.on('mouseleave', function () {
            updateCalendarMaxDayAndTime(element, true);
        });

        initTouchScalingSupport(that);

        updateDynamicSizes(that);
    }

    function initTouchScalingSupport(courseCalendar) {
        var calendar = courseCalendar.element;

        // Based on the CSS rule:
        // .fc-time-grid .fc-slats td {
        //     height: 1.5em;
        // }
        var gridSlotHeight = 1.5;

        var scaling = false;
        var verticalCenter;
        var pendingAnimationRequest = null;
        var renderRequired = false;
        var previousDist;

        // Based on:
        // https://stackoverflow.com/a/11183333

        calendar.get(0).addEventListener('touchstart', function (event) {
            // https://plus.google.com/+RickByers/posts/GHwpqnAFATf
            event.target.addEventListener('touchmove', onTouchMove, {passive: true});
            event.target.addEventListener('touchend', onTouchEnd, {passive: true});
            event.target.addEventListener('touchcancel', onTouchEnd, {passive: true});

            if (!scaling && event.touches.length >= 2) {
                scaling = true;
                verticalCenter = getVerticalCenter(event.touches);
                previousDist = Math.hypot(
                    event.touches[0].pageX - event.touches[1].pageX,
                    event.touches[0].pageY - event.touches[1].pageY);

                pendingAnimationRequest = window.requestAnimationFrame(renderNewSlotHeight);
            } else if (scaling && event.touches.length < 2) {
                scaling = false;
                endScaling();
            }
        }, {passive: true});

        function onTouchMove(event) {
            if (scaling && event.touches.length >= 2) {
                var dist = Math.hypot(
                    event.touches[0].pageX - event.touches[1].pageX,
                    event.touches[0].pageY - event.touches[1].pageY);
                scaleGridSlotHeight(dist / previousDist);
                previousDist = dist;
            }
        }

        function onTouchEnd(event) {
            if (scaling) {
                if (event.type === 'touchcancel' || event.touches.length < 2) {
                    scaling = false;
                    endScaling();
                }
            }

            var targetStillTouched = false;
            for (var i = 0; i < event.touches.length; i++) {
                var touch = event.touches[i];
                if (touch.target === event.target) {
                    targetStillTouched = true;
                    break;
                }
            }

            if (!targetStillTouched) {
                event.target.removeEventListener('touchmove', onTouchMove);
                event.target.removeEventListener('touchend', onTouchEnd);
                event.target.removeEventListener('touchcancel', onTouchEnd);
            }
        }

        function endScaling() {
            if (pendingAnimationRequest !== null) {
                window.cancelAnimationFrame(pendingAnimationRequest);
                renderNewSlotHeight();
            }
        }

        function scaleGridSlotHeight(scale) {
            var prevHeight = gridSlotHeight;
            gridSlotHeight *= scale;
            if (gridSlotHeight < 1.5) {
                gridSlotHeight = 1.5;
            } else if (gridSlotHeight > 4.5) {
                gridSlotHeight = 4.5;
            }

            if (gridSlotHeight !== prevHeight) {
                renderRequired = true;
            }
        }

        function renderNewSlotHeight() {
            if (renderRequired) {
                var timeGrid = calendar.find('.fc-time-grid');
                var heightBefore = timeGrid.height();

                calendar.find('.fc-time-grid .fc-slats td').css('height', gridSlotHeight + 'em');

                calendar.fullCalendar('render');
                calendar.fullCalendar('rerenderEvents');

                var heightAfter = timeGrid.height();

                // Make verticalCenter the vertical anchor of the zoom.
                $(window).scrollTop($(window).scrollTop() + (heightAfter - heightBefore) * verticalCenter);

                renderRequired = false;
            }

            if (scaling) {
                pendingAnimationRequest = window.requestAnimationFrame(renderNewSlotHeight);
            } else {
                pendingAnimationRequest = null;
            }
        }

        function getVerticalCenter(touches) {
            var timeGrid = calendar.find('.fc-time-grid');
            var offset = timeGrid.offset();
            var top = offset.top;
            var height = timeGrid.height();

            var centerY = (touches[0].pageY + touches[1].pageY) / 2;

            var centerYRelative = (centerY - top) / height;
            if (centerYRelative < 0) {
                centerYRelative = 0;
            } else if (centerYRelative > 1) {
                centerYRelative = 1;
            }

            return centerYRelative;
        }
    }

    function updateDynamicSizes(courseCalendar) {
        var calendar = courseCalendar.element;

        // This is an ugly hack. FullCalendar calculates the positions of event
        // elements dynamically, but the print layout doesn't interpret the css
        // font-size rules correctly, so the elements are rendered in the wrong
        // positions. This workaround creates a print-only stylesheet with the
        // calculated sizes. Note that it assumes that there's only one calendar
        // element on the page.
        var css = '';

        var el1 = $('.fc-time-grid .fc-slats td', calendar)[0];
        if (el1) {
            var fontSize1 = window.getComputedStyle(el1).getPropertyValue('font-size');
            css += '.course-calendar .fc-time-grid .fc-slats td { font-size: ' + fontSize1 + '; }';
        }

        var el2 = $('.fc-event', calendar)[0];
        if (el2) {
            var fontSize2 = window.getComputedStyle(el2).getPropertyValue('font-size');
            css += '.course-calendar .fc-event { font-size: ' + fontSize2 + '; }';
        } else {
            courseCalendar.printStyleHackWaitingForEvent = true;
        }

        if (css) {
            css = '@media print { ' + css + ' }';

            var styleElement = courseCalendar.printStyleHackStyleElement;
            if (!styleElement) {
                styleElement = document.createElement('style');
                document.head.appendChild(styleElement);
                courseCalendar.printStyleHackStyleElement = styleElement;
            }

            styleElement.textContent = css;
        }
    }

    function stringHexEncode(str) {
        var result = '';
        for (var i = 0; i < str.length; i++) {
            var hex = str.charCodeAt(i).toString(16);
            result += ('000' + hex).slice(-4);
        }
        return result;
    }

    function getLessonType(courseNumber, lesson) {
        // Sport courses have a non-standard format, treat all of the lessons as the same type.
        if (/^(394[89]\d\d|03940[89]\d\d)$/.test(courseNumber)) {
            return 'sport';
        } else {
            return stringHexEncode(lesson['סוג']);
        }
    }

    function getEventLessonType(event) {
        return getLessonType(event.courseNumber, event.lessonData);
    }

    function updateLessonEvents(calendar, events) {
        events = events.slice(); // make a copy
        events.forEach(function (value, index) {
            events[index] = $.extend({}, events[index]); // make a copy

            // Delete properties which are not shared among events with the same id.
            delete events[index].title;
            delete events[index].lessonData;
        });
        calendar.fullCalendar('updateEvents', events);
    }

    function updateLessonEvent(calendar, event) {
        updateLessonEvents(calendar, [event]);
    }

    function getCourseConflictedStatus(calendar, course) {
        var lessonTypesAvailable = {};
        var lessonTypesVisible = {};

        calendar.fullCalendar('clientEvents', function (event) {
            if (event.courseNumber !== course || event.lessonTypeHidden) {
                return false;
            }

            var type = getLessonType(course, event.lessonData);
            lessonTypesAvailable[type] = true;
            if (event.start.week() === 1) {
                lessonTypesVisible[type] = true;
            }

            return false;
        });

        return Object.keys(lessonTypesAvailable).some(function (type) {
            return !lessonTypesVisible[type];
        });
    }

    function getCourseHiddenLessonTypes(calendar, course, courseManager) {
        var lessonTypesHidden = {};

        calendar.fullCalendar('clientEvents', function (event) {
            if (event.courseNumber !== course || !event.lessonTypeHidden) {
                return false;
            }

            var lesson = event.lessonData;
            var lessonType = courseManager.getLessonType(lesson);
            lessonTypesHidden[lessonType] = true;

            return false;
        });

        return Object.keys(lessonTypesHidden);
    }

    function updateCalendarMaxDayAndTime(calendar, ignoreHover) {
        var minTime = calendar.fullCalendar('getCalendar').moment('2017-01-01T08:30:00');
        var maxTime = calendar.fullCalendar('getCalendar').moment('2017-01-01T18:30:00');
        var maxDay = 4;

        calendar.fullCalendar('clientEvents', function (event) {
            // Only displayed events determine the visible range.
            if (event.isAvailableSlot || event.start.week() !== 1) {
                return false;
            }

            // Subtract one minute to treat 24:00 as the previous day.
            var endDay = event.end.clone().add(-1, 'minute').day();
            if (maxDay < endDay) {
                maxDay = endDay;
            }

            var start = event.start.clone().set({year: 2017, month: 0, date: 1});
            var end = event.end.clone().set({year: 2017, month: 0, date: 1});

            if (event.end.day() !== event.start.day()) {
                // Event spans to more than one day, display up to 24:00 to make sure it's visible.
                end = calendar.fullCalendar('getCalendar').moment('2017-01-01T24:00:00');
            }

            if (minTime.isAfter(start)) {
                minTime = start;
            }

            if (maxTime.isBefore(end)) {
                maxTime = end;
            }

            return false;
        });

        // Round to the nearest half hour.
        if (minTime.minute() >= 30) {
            minTime.set({minute: 30, second: 0, millisecond: 0});
        } else {
            minTime.set({minute: 0, second: 0, millisecond: 0});
        }

        if (maxTime.hour() === 0) {
            maxTime.set({minute: 0, second: 0, millisecond: 0});
        } else if (maxTime.minute() > 30) {
            maxTime.set({hour: maxTime.hour() + 1, minute: 0, second: 0, millisecond: 0});
        } else if (maxTime.minute() > 0) {
            maxTime.set({minute: 30, second: 0, millisecond: 0});
        } else {
            maxTime.set({minute: 0, second: 0, millisecond: 0});
        }

        minTime = minTime.format('HH:mm:ss');
        maxTime = maxTime.format('kk:mm:ss');
        var hiddenDays = [];
        for (var i = maxDay + 1; i < 7; i++) {
            hiddenDays.push(i);
        }

        var currentMinTime = calendar.fullCalendar('option', 'minTime');
        var currentMaxTime = calendar.fullCalendar('option', 'maxTime');
        var currentHiddenDays = calendar.fullCalendar('option', 'hiddenDays');

        // Shrinking the range shifts the layout under the pointer, wait until it leaves.
        if (!ignoreHover && calendar.is(':hover')) {
            if (minTime > currentMinTime) {
                minTime = currentMinTime;
            }

            if (maxTime < currentMaxTime) {
                maxTime = currentMaxTime;
            }

            if (hiddenDays.length > currentHiddenDays.length) {
                hiddenDays = currentHiddenDays;
            }
        }

        // Only apply options that changed, avoids re-rendering if not needed, which is very slow.
        var newOptions = {};

        if (minTime !== currentMinTime) {
            newOptions.minTime = minTime;
        }

        if (maxTime !== currentMaxTime) {
            newOptions.maxTime = maxTime;
        }

        if (JSON.stringify(hiddenDays) !== JSON.stringify(currentHiddenDays)) {
            newOptions.hiddenDays = hiddenDays;
        }

        if (Object.keys(newOptions).length > 0) {
            calendar.fullCalendar('option', newOptions);
        }
    }

    function areEventsOverlapping(event1, event2) {
        if (event1.start.day() !== event2.start.day()) {
            return false;
        }

        var startTime1 = event1.start.clone().year(0).month(0).date(1);
        var endTime1 = event1.end.clone().year(0).month(0).date(1);
        var startTime2 = event2.start.clone().year(0).month(0).date(1);
        var endTime2 = event2.end.clone().year(0).month(0).date(1);

        return startTime1.isBefore(endTime2) && endTime1.isAfter(startTime2);
    }

    function makeLessonEvent(courseCalendar, course, lesson) {
        var lessonType = getLessonType(course, lesson);
        var lessonStartEnd = courseCalendar.courseManager.parseLessonTime(lesson['שעה']);

        var dayMapping = {
            'ראשון': 1,
            'שני': 2,
            'שלישי': 3,
            'רביעי': 4,
            'חמישי': 5,
            'שישי': 6,
            'א': 1,
            'ב': 2,
            'ג': 3,
            'ד': 4,
            'ה': 5,
            'ו': 6
        };

        var lessonStartDay = dayMapping[lesson['יום']];
        var lessonEndDay = lessonStartDay;
        if (lessonStartEnd.end === '00:00') {
            lessonEndDay++;
        }

        var eventStartEnd = {
            start: courseCalendar.element.fullCalendar('getCalendar').moment('2017-01-0' + lessonStartDay + 'T' + lessonStartEnd.start + ':00'),
            end: courseCalendar.element.fullCalendar('getCalendar').moment('2017-01-0' + lessonEndDay + 'T' + lessonStartEnd.end + ':00')
        };

        var eventId = course + '.' + lesson['מס.'] + '.' + lessonType;

        var general = courseCalendar.courseManager.getGeneralInfo(course);

        var title = courseCalendar.courseManager.getLessonTypeAndNumber(lesson);
        if (lesson['בניין']) {
            title += '\n' + lesson['בניין'];
            if (lesson['חדר']) {
                title += ' ' + lesson['חדר'];
            }
        }
        if (lesson['מרצה/מתרגל']) {
            var staffLines = lesson['מרצה/מתרגל'].split('\n');
            if (staffLines.length > 3) {
                var staffLinesCount = staffLines.length;
                staffLines = staffLines.slice(0, 2);
                staffLines.push('ועוד ' + (staffLinesCount - 2) + ' אחרים');
            }

            title += '\n' + staffLines.join('\n');
        }
        title += '\n' + general['שם מקצוע'];

        return {
            id: eventId,
            title: title,
            start: eventStartEnd.start,
            end: eventStartEnd.end,
            backgroundColor: courseCalendar.colorGenerator(course),
            textColor: 'white',
            borderColor: 'white',
            editable: false,
            className: 'calendar-item-course-' + course +
                ' calendar-item-course-' + course + '-type-' + lessonType +
                ' calendar-item-course-' + course + '-lesson-' + lesson['מס.'],
            courseNumber: course,
            lessonData: lesson,
            selected: false,
            temporary: false
        };
    }

    function initCreateCourseEvents(courseCalendar, course) {
        var schedule = courseCalendar.courseManager.getSchedule(course);
        if (schedule.length === 0) {
            return [];
        }

        var lessonsAdded = {};
        var events = [];

        for (var i = 0; i < schedule.length; i++) {
            var lesson = schedule[i];
            if (lessonsAdded[lesson['מס.']] && lessonsAdded[lesson['מס.']] !== lesson['קבוצה']) {
                continue;
            }

            events.push(makeLessonEvent(courseCalendar, course, lesson));
            lessonsAdded[lesson['מס.']] = lesson['קבוצה'];
        }

        return events;
    }

    function initSelectLesson(events, courseNumber, lessonType, lessonNumber) {
        var selected = false;
        var conflictedIds = {};

        if (lessonNumber !== '-') {
            events.forEach(function (cbEvent) {
                if (cbEvent.start.week() === 1 &&
                    !cbEvent.selected &&
                    cbEvent.courseNumber === courseNumber &&
                    getEventLessonType(cbEvent) === lessonType &&
                    cbEvent.lessonData['מס.'] === lessonNumber) {

                    cbEvent.selected = true;
                    selected = true;

                    markConflictedEvents(cbEvent);
                }
            });
        } else {
            selected = true;
        }

        if (selected) {
            events.forEach(function (cbEvent) {
                if (cbEvent.courseNumber === courseNumber &&
                    getEventLessonType(cbEvent) === lessonType &&
                    cbEvent.lessonData['מס.'] !== lessonNumber) {
                    // Different lesson number of the same course and type - can no longer be selected.
                    cbEvent.start.add(7, 'days');
                    cbEvent.end.add(7, 'days');

                    if (lessonNumber === '-') {
                        cbEvent.lessonTypeHidden = true;
                    }
                }

                if (conflictedIds[cbEvent.id]) {
                    var weeks = conflictedIds[cbEvent.id];
                    cbEvent.start.add(7 * weeks, 'days');
                    cbEvent.end.add(7 * weeks, 'days');
                }
            });
        }

        function markConflictedEvents(event) {
            events.forEach(function (cbEvent) {
                if (cbEvent.courseNumber === event.courseNumber &&
                    getEventLessonType(cbEvent) === getEventLessonType(event)) {
                    return;
                }

                if (areEventsOverlapping(cbEvent, event)) {
                    if (!conflictedIds[cbEvent.id]) {
                        conflictedIds[cbEvent.id] = 0;
                    }
                    conflictedIds[cbEvent.id]++;
                }
            });
        }
    }

    var AVAILABLE_SLOT_DAYS = [
        { dayNum: 1, name: 'ראשון' },
        { dayNum: 2, name: 'שני' },
        { dayNum: 3, name: 'שלישי' },
        { dayNum: 4, name: 'רביעי' },
        { dayNum: 5, name: 'חמישי' }
    ];

    function makeAvailableSlotEvent(courseCalendar, dayNum, dayName, startStr, endStr, startMoment, endMoment) {
        var slotKey = 'available_slot.' + dayNum + '.' + startStr + '-' + endStr;

        return {
            id: 'available_slot_' + dayNum + '_' + startStr.replace(':', ''),
            title: '',
            start: startMoment,
            end: endMoment,
            backgroundColor: courseCalendar.colorGenerator('הצג חלונות פנויים'),
            textColor: 'white',
            borderColor: 'white',
            editable: false,
            className: 'calendar-item-available-slot',
            courseNumber: null,
            lessonData: null,
            selected: true,
            temporary: false,
            isAvailableSlot: true,
            slotKey: slotKey,
            slotDayName: dayName,
            slotTimeRange: startStr + ' - ' + endStr
        };
    }

    function updateAvailableSlots(courseCalendar) {
        var calendar = courseCalendar.element;

        calendar.find('.calendar-item-available-slot .calendar-item-friend-badge[data-toggle="tooltip"], .calendar-item-available-slot .calendar-item-shared-me-badge[data-toggle="tooltip"]').tooltip('hide');
        calendar.fullCalendar('removeEvents', function (event) {
            return Boolean(event.isAvailableSlot);
        });

        if (!courseCalendar.showAvailableSlots) {
            return;
        }

        var occupiedEvents = calendar.fullCalendar('clientEvents', function (event) {
            return !event.isAvailableSlot && !event.temporary && event.start.week() === 1 && event.selected;
        });

        var calObj = calendar.fullCalendar('getCalendar');
        var slotEvents = [];

        AVAILABLE_SLOT_DAYS.forEach(function (dayInfo) {
            for (var hour = 8; hour < 18; hour++) {
                var startStr = ('0' + hour).slice(-2) + ':30';
                var endStr = ('0' + (hour + 1)).slice(-2) + ':30';
                var slotStart = calObj.moment('2017-01-0' + dayInfo.dayNum + 'T' + startStr + ':00');
                var slotEnd = calObj.moment('2017-01-0' + dayInfo.dayNum + 'T' + endStr + ':00');
                var slotRange = { start: slotStart, end: slotEnd };

                var isOccupied = occupiedEvents.some(function (ev) {
                    return areEventsOverlapping(ev, slotRange);
                });

                if (!isOccupied) {
                    slotEvents.push(makeAvailableSlotEvent(
                        courseCalendar,
                        dayInfo.dayNum,
                        dayInfo.name,
                        startStr,
                        endStr,
                        slotStart,
                        slotEnd
                    ));
                }
            }
        });

        if (slotEvents.length > 0) {
            calendar.fullCalendar('renderEvents', slotEvents);
        }
    }

    function makeCustomEvent(courseCalendar, eventId, eventTitle, start, end) {
        return {
            id: eventId,
            className: 'custom-event',
            title: eventTitle,
            start: start,
            end: end,
            backgroundColor: courseCalendar.colorGenerator(eventTitle),
            textColor: 'white',
            borderColor: 'white',
            editable: !courseCalendar.readonly,
            constraint: {
                start: '2017-01-01T00:00:00',
                end: '2017-01-07T24:00:00'
            },
            courseNumber: null,
            lessonData: null,
            selected: true,
            temporary: false
        };
    }

    function onSelect(start, end) {
        var that = this;
        var calendar = that.element;

        BootstrapDialog.show({
            title: 'הוספת אירוע מותאם אישית',
            message: $('<textarea class="form-control" placeholder="תיאור האירוע"></textarea>'),
            onshown: function (dialog) {
                dialog.getModalBody().find('textarea').focus();
            },
            onhide: function (dialog) {
                calendar.fullCalendar('unselect');
            },
            buttons: [{
                label: 'הוסף',
                cssClass: 'btn-primary',
                action: function (dialog) {
                    dialog.close();

                    var eventTitle = dialog.getModalBody().find('textarea').val().trim();
                    if (eventTitle === '') {
                        return;
                    }

                    var eventIdCounter = Math.round(Date.now() / 1000);
                    var eventId = 'custom_event_' + eventIdCounter;
                    while (calendar.fullCalendar('clientEvents', eventId).length > 0) {
                        eventIdCounter++;
                        eventId = 'custom_event_' + eventIdCounter;
                    }

                    calendar.fullCalendar('renderEvent', makeCustomEvent(that, eventId, eventTitle, start, end));
                    updateCalendarMaxDayAndTime(calendar);
                    updateAvailableSlots(that);

                    that.onCustomEventAdded(eventIdCounter, {
                        title: eventTitle,
                        start: start.format(),
                        end: end.format()
                    });
                }
            }]
        });
    }

    function onCustomEventMoveResize(event) {
        if (event.courseNumber !== null || event.isAvailableSlot) {
            return;
        }

        var that = this;
        var calendar = that.element;

        updateCalendarMaxDayAndTime(calendar);
        updateAvailableSlots(that);

        that.onCustomEventUpdated(event.id.replace(/^custom_event_/, ''), {
            title: event.title,
            start: event.start.format(),
            end: event.end.format()
        });
    }

    function onEventClick(event, jsEvent) {
        if (event.isAvailableSlot) {
            return;
        }

        if (this.readonly) {
            return;
        }

        var that = this;
        var calendar = that.element;

        // The ':hover' check is for mobile, otherwise clicking on an event
        // can trigger the hide button even though it wasn't visible when clicking.
        if ($(jsEvent.target).hasClass('calendar-item-unselected-hide-button') && $(jsEvent.target).is(':hover')) {
            gtag('event', 'calendar-hide-click');

            var courseTitle = that.courseManager.getTitle(event.courseNumber);
            var lesson = event.lessonData;
            var lessonType = that.courseManager.getLessonType(lesson);

            var title = 'הסתרת אירועים מסוג ' + lessonType;
            var message = 'הפעולה תסתיר אירועים מסוג ' + lessonType + ' עבור הקורס ' + courseTitle + '. ' +
                'ניתן לבטל את ההסתרה על ידי ביטול בחירת הקורס ובחירתו מחדש.';

            BootstrapDialog.show({
                title: title,
                message: message,
                buttons: [{
                    label: 'הסתר',
                    cssClass: 'btn-primary',
                    action: function (dialog) {
                        gtag('event', 'calendar-hide-proceed');

                        dialog.close();

                        var targetLessonTypeEvents = calendar.fullCalendar('clientEvents', function (cbEvent) {
                            return cbEvent.courseNumber === event.courseNumber &&
                                getEventLessonType(cbEvent) === getEventLessonType(event);
                        });

                        targetLessonTypeEvents.forEach(function (cbEvent) {
                            cbEvent.start.add(7, 'days');
                            cbEvent.end.add(7, 'days');
                            cbEvent.lessonTypeHidden = true;
                        });

                        updateLessonEvents(calendar, targetLessonTypeEvents);
                        updateCalendarMaxDayAndTime(calendar);
                        updateAvailableSlots(that);

                        that.onLessonSelected(event.courseNumber, '-', getEventLessonType(event));

                        var lessonTypesHidden = getCourseHiddenLessonTypes(calendar, event.courseNumber, that.courseManager);
                        that.onLessonTypesHidden(event.courseNumber, lessonTypesHidden);
                    }
                }, {
                    label: 'סגור',
                    action: function (dialog) {
                        dialog.close();
                    }
                }]
            });

            return;
        }

        if (event.courseNumber === null) {
            BootstrapDialog.show({
                title: 'עריכת אירוע מותאם אישית',
                message: $('<textarea class="form-control" placeholder="תיאור האירוע"></textarea>').val(event.title),
                onshown: function (dialog) {
                    dialog.getModalBody().find('textarea').focus();
                },
                buttons: [{
                    label: 'ערוך',
                    cssClass: 'btn-primary',
                    action: function (dialog) {
                        dialog.close();

                        var eventTitle = dialog.getModalBody().find('textarea').val().trim();
                        if (eventTitle === '') {
                            return;
                        }

                        event.title = eventTitle;
                        event.backgroundColor = that.colorGenerator(eventTitle);
                        calendar.fullCalendar('updateEvent', event);

                        that.onCustomEventUpdated(event.id.replace(/^custom_event_/, ''), {
                            title: eventTitle,
                            start: event.start.format(),
                            end: event.end.format()
                        });
                    }
                }, {
                    label: 'הסר',
                    action: function (dialog) {
                        dialog.close();

                        calendar.fullCalendar('removeEvents', event.id);
                        updateCalendarMaxDayAndTime(calendar);
                        updateAvailableSlots(that);

                        that.onCustomEventRemoved(event.id.replace(/^custom_event_/, ''));
                    }
                }]
            });

            return;
        }

        var selectingEvent = !event.selected;
        var conflictedCourses = {};

        event.selected = selectingEvent;
        updateLessonEvent(calendar, event);

        var sameLessonTypeEvents = calendar.fullCalendar('clientEvents', function (cbEvent) {
            if (cbEvent.courseNumber === event.courseNumber &&
                getEventLessonType(cbEvent) === getEventLessonType(event)) {

                if (cbEvent.lessonData['מס.'] === event.lessonData['מס.']) {
                    // There might be multiple events for the same course, type, and number, process them all.
                    handleConflictedEvents(cbEvent);
                    return false;
                } else {
                    // Different lesson number of the same course and type - can no longer be selected.
                    return true;
                }
            }
            return false;
        });

        sameLessonTypeEvents.forEach(function (cbEvent) {
            cbEvent.start.add(selectingEvent ? 7 : -7, 'days');
            cbEvent.end.add(selectingEvent ? 7 : -7, 'days');
        });

        updateLessonEvents(calendar, sameLessonTypeEvents);
        updateCalendarMaxDayAndTime(calendar);
        updateAvailableSlots(that);

        Object.keys(conflictedCourses).forEach(function (conflictedCourse) {
            var conflicted = getCourseConflictedStatus(calendar, conflictedCourse);
            that.onCourseConflictedStatusChanged(conflictedCourse, conflicted);
        });

        if (selectingEvent) {
            that.onLessonSelected(event.courseNumber, event.lessonData['מס.'], getEventLessonType(event));
        } else {
            that.onLessonUnselected(event.courseNumber, event.lessonData['מס.'], getEventLessonType(event));
        }

        function handleConflictedEvents(event) {
            var conflictedIds = {};

            var conflictedEvents = calendar.fullCalendar('clientEvents', function (cbEvent) {
                if (cbEvent.courseNumber === null) {
                    return false;
                }

                if (cbEvent.courseNumber === event.courseNumber &&
                    getEventLessonType(cbEvent) === getEventLessonType(event)) {
                    return false;
                }

                if (areEventsOverlapping(cbEvent, event)) {
                    if (!conflictedIds[cbEvent.id]) {
                        conflictedIds[cbEvent.id] = 1;
                        return true;
                    }
                    conflictedIds[cbEvent.id]++;
                    return false;
                }

                return false;
            });

            for (var i = 0; i < conflictedEvents.length; i++) {
                var weeks = conflictedIds[conflictedEvents[i].id];
                conflictedEvents[i].start.add((selectingEvent ? 7 : -7) * weeks, 'days');
                conflictedEvents[i].end.add((selectingEvent ? 7 : -7) * weeks, 'days');
                conflictedCourses[conflictedEvents[i].courseNumber] = true;
            }

            updateLessonEvents(calendar, conflictedEvents);
        }
    }

    function onEventMouseover(event) {
        if (event.isAvailableSlot) {
            $('.calendar-item-available-slot', this.element).addClass('calendar-item-same-course-as-hovered');
            if (this.onAvailableSlotHoverIn) {
                this.onAvailableSlotHoverIn();
            }
            return;
        }

        if (event.courseNumber === null) {
            return;
        }

        $('.calendar-item-course-' + event.courseNumber, this.element).addClass('calendar-item-same-course-as-hovered');
        $('.calendar-item-course-' + event.courseNumber + '-type-' + getEventLessonType(event), this.element).addClass('calendar-item-same-type-as-hovered');
        this.onCourseHoverIn(event.courseNumber);
    }

    function onEventMouseout(event) {
        if (event.isAvailableSlot) {
            $('.calendar-item-available-slot', this.element).removeClass('calendar-item-same-course-as-hovered');
            if (this.onAvailableSlotHoverOut) {
                this.onAvailableSlotHoverOut();
            }
            return;
        }

        if (event.courseNumber === null) {
            return;
        }

        $('.calendar-item-course-' + event.courseNumber, this.element).removeClass('calendar-item-same-course-as-hovered');
        $('.calendar-item-course-' + event.courseNumber + '-type-' + getEventLessonType(event), this.element).removeClass('calendar-item-same-type-as-hovered');
        this.onCourseHoverOut(event.courseNumber);
    }

    function showEventFriendsModal(courseCalendar, event, eventFriendData) {
        var isAvailableSlot = Boolean(event.isAvailableSlot);
        var courseNumber = event.courseNumber;
        var courseTitle = isAvailableSlot ? 'חלון פנוי' : courseCalendar.courseManager.getTitle(courseNumber);

        var modalContent = $('<div class="event-friends-modal-container"></div>');

        // Event details header
        var detailsBox = $('<div class="event-friends-details-box p-3 mb-3 rounded border"></div>');
        detailsBox.append($('<div class="event-friends-title font-weight-bold mb-1"></div>').text(courseTitle));

        var parts = [];
        if (isAvailableSlot) {
            if (event.slotDayName) {
                parts.push('יום ' + event.slotDayName);
            }
            if (event.slotTimeRange) {
                parts.push(event.slotTimeRange);
            }
        } else if (event.lessonData) {
            if (event.lessonData['יום']) {
                parts.push('יום ' + event.lessonData['יום']);
            }
            if (event.lessonData['שעה']) {
                parts.push(event.lessonData['שעה']);
            }
            if (event.lessonData['בניין']) {
                var place = event.lessonData['בניין'];
                if (event.lessonData['חדר']) {
                    place += ' ' + event.lessonData['חדר'];
                }
                parts.push(place);
            }
            if (event.lessonData['מרצה/מתרגל']) {
                var teachers = event.lessonData['מרצה/מתרגל'].split('\n').join(', ');
                parts.push(teachers);
            }
        }
        if (parts.length > 0) {
            detailsBox.append($('<div class="event-friends-subtitle small"></div>').text(parts.join(' | ')));
        }
        modalContent.append(detailsBox);

        // Save a spot for me button
        var saveSpotBox = $('<div class="event-friends-save-spot-box mb-3"></div>');
        var saveSpotBtn = $('<button type="button" class="btn btn-primary btn-block btn-save-spot-request d-flex align-items-center justify-content-center py-2 font-weight-bold" data-action="save-spot-for-me">' +
            '<i class="fas fa-chair ml-2"></i> <span>שמור לי מקום!</span>' +
            '</button>');
        saveSpotBox.append(saveSpotBtn);
        if (!isAvailableSlot) {
            modalContent.append(saveSpotBox);
        }

        // Friends list
        var friends = (eventFriendData && eventFriendData.friends) || [];
        if (friends.length === 0) {
            saveSpotBtn.prop('disabled', true).addClass('disabled').attr('title', 'אין חברים באירוע זה');
            modalContent.append($('<div class="event-friends-empty text-center py-3">אין חברים באירוע זה.</div>'));
        } else {
            var friendsList = $('<div class="list-group"></div>');
            friends.forEach(function (f) {
                var item = $('<div class="list-group-item event-friends-item d-flex justify-content-between align-items-center py-2 px-3"></div>');

                var friendName = f.username || f.displayName || 'חבר';
                var leftSide = $('<div class="d-flex align-items-center" style="cursor: pointer;" title="לחץ לצפייה במערכת של ' + friendName + '"></div>');
                leftSide.append($('<span class="ml-3 text-danger"><i class="fas fa-heart fa-lg"></i></span>'));

                var infoDiv = $('<div></div>');
                var nameDiv = $('<div class="event-friends-name font-weight-bold"></div>').text(friendName);
                if (typeof RoleManager !== 'undefined') {
                    RoleManager.applyRoleHover(nameDiv, f);
                } else if (f.isAdmin || f.level === 1) {
                    nameDiv.addClass('admin-golden-gradient');
                } else if (f.level === 2) {
                    nameDiv.addClass('role-atmosphere-gradient');
                }
                infoDiv.append(nameDiv);
                if (f.email) {
                    infoDiv.append($('<div class="event-friends-email small"></div>').text(f.email));
                }
                leftSide.append(infoDiv);

                var doView = function () {
                    $('.modal').modal('hide');
                    var viewFn = window.cheeseForkViewFriendSchedule;
                    if (viewFn && f.uid) {
                        viewFn(f.uid, friendName);
                    }
                };
                leftSide.click(doView);

                var viewBtn = $('<button type="button" class="btn btn-sm btn-outline-primary">' +
                    '<i class="fas fa-calendar-alt ml-1"></i> צפה במערכת' +
                    '</button>').click(doView);

                item.append(leftSide, viewBtn);
                friendsList.append(item);
            });
            modalContent.append(friendsList);
        }

        if (isAvailableSlot) {
            var busyFriends = (eventFriendData && eventFriendData.busyFriends) || [];
            if (busyFriends.length > 0) {
                var busySection = $('<div class="event-friends-busy-section mt-3"></div>');
                var toggleBtn = $('<button type="button" class="btn btn-sm btn-block event-friends-busy-toggle d-flex justify-content-between align-items-center py-2 px-3 rounded border">' +
                    '<span class="font-weight-bold"><i class="fas fa-user-clock ml-2"></i> שאר החברים (' + busyFriends.length + ')</span>' +
                    '<i class="fas fa-chevron-down event-friends-busy-chevron"></i>' +
                    '</button>');
                var busyList = $('<div class="list-group mt-2" style="display: none;"></div>');

                busyFriends.forEach(function (bf) {
                    var item = $('<div class="list-group-item event-friends-item d-flex justify-content-between align-items-center py-2 px-3"></div>');

                    var friendName = bf.username || bf.displayName || 'חבר';
                    var leftSide = $('<div class="d-flex align-items-center" style="cursor: pointer; min-width: 0; flex: 1;" title="לחץ לצפייה במערכת של ' + friendName + '"></div>');
                    leftSide.append($('<span class="ml-3 text-secondary flex-shrink-0"><i class="fas fa-user-clock fa-lg"></i></span>'));

                    var infoDiv = $('<div style="min-width: 0; flex: 1;"></div>');
                    var nameRow = $('<div class="d-flex align-items-center flex-wrap" style="gap: 6px;"></div>');
                    var nameDiv = $('<div class="event-friends-name font-weight-bold"></div>').text(friendName);
                    if (typeof RoleManager !== 'undefined') {
                        RoleManager.applyRoleHover(nameDiv, bf);
                    } else if (bf.isAdmin || bf.level === 1) {
                        nameDiv.addClass('admin-golden-gradient');
                    } else if (bf.level === 2) {
                        nameDiv.addClass('role-atmosphere-gradient');
                    }
                    nameRow.append(nameDiv);

                    var attendingEvents = bf.attendingEvents || [];
                    attendingEvents.forEach(function (evLabel) {
                        var evBadge = $('<span class="badge event-friends-attending-badge"></span>').text(evLabel);
                        nameRow.append(evBadge);
                    });

                    infoDiv.append(nameRow);
                    if (bf.email) {
                        infoDiv.append($('<div class="event-friends-email small"></div>').text(bf.email));
                    }
                    leftSide.append(infoDiv);

                    var doView = function () {
                        $('.modal').modal('hide');
                        var viewFn = window.cheeseForkViewFriendSchedule;
                        if (viewFn && bf.uid) {
                            viewFn(bf.uid, friendName);
                        }
                    };
                    leftSide.click(doView);

                    var viewBtn = $('<button type="button" class="btn btn-sm btn-outline-primary flex-shrink-0 mr-2">' +
                        '<i class="fas fa-calendar-alt ml-1"></i> צפה במערכת' +
                        '</button>').click(doView);

                    item.append(leftSide, viewBtn);
                    busyList.append(item);
                });

                toggleBtn.click(function () {
                    var chevron = toggleBtn.find('.event-friends-busy-chevron');
                    if (busyList.is(':visible')) {
                        busyList.slideUp(150);
                        chevron.removeClass('fa-chevron-up').addClass('fa-chevron-down');
                    } else {
                        busyList.slideDown(150);
                        chevron.removeClass('fa-chevron-down').addClass('fa-chevron-up');
                    }
                });

                busySection.append(toggleBtn, busyList);
                modalContent.append(busySection);
            }
        }

        saveSpotBtn.click(function () {
            var currentUser = (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser) ? firebase.auth().currentUser : null;
            if (!currentUser) {
                alert('יש להתחבר כדי לשלוח בקשת שמירת מקום.');
                return;
            }

            var recipientFriends = friends.filter(function (f) {
                return f.uid && f.uid !== currentUser.uid;
            });

            if (recipientFriends.length === 0) {
                alert('אין חברים ברשימה זו שניתן לשלוח להם בקשה.');
                return;
            }

            saveSpotBtn.prop('disabled', true).addClass('disabled')
                .html('<i class="fas fa-spinner fa-spin ml-2"></i> <span>שולח...</span>');

            var eventDetails = parts.join(' | ');
            var senderName = (typeof personalArea !== 'undefined' && personalArea && personalArea.getCurrentUsername) ?
                personalArea.getCurrentUsername() :
                (currentUser.displayName || (currentUser.email ? currentUser.email.split('@')[0] : 'חבר'));

            var notifMessage = senderName + ': "שמור לי מקום!" ב-' + courseTitle + (eventDetails ? ' (' + eventDetails + ')' : '');

            var db = courseCalendar.getFirestoreDb ? courseCalendar.getFirestoreDb() : (courseCalendar.firestoreDb || (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0 && firebase.firestore ? firebase.firestore() : null));
            if (!db) {
                alert('שגיאת התחברות למסד הנתונים');
                saveSpotBtn.prop('disabled', false).removeClass('disabled')
                    .html('<i class="fas fa-chair ml-2"></i> <span>שמור לי מקום!</span>');
                return;
            }

            var recipientUids = recipientFriends.map(function (f) { return f.uid; });
            var spotRequestRef = db.collection('spotRequests').doc();
            var spotRequestId = spotRequestRef.id;

            var spotRequestData = {
                requestId: spotRequestId,
                requesterUid: currentUser.uid,
                requesterUsername: senderName,
                courseNumber: courseNumber || '',
                courseTitle: courseTitle || '',
                eventDetails: eventDetails || '',
                lessonType: (event.lessonData && courseCalendar.courseManager) ? (courseCalendar.courseManager.getLessonType(event.lessonData) || '') : '',
                lessonNum: (event.lessonData && event.lessonData['מס.']) ? String(event.lessonData['מס.']) : '',
                recipients: recipientUids,
                status: 'pending',
                savedByUid: null,
                savedByUsername: null,
                createdAt: Date.now(),
                updatedAt: Date.now()
            };

            spotRequestRef.set(spotRequestData).then(function () {
                var notifPromises = recipientUids.map(function (targetUid) {
                    var notifRef = db.collection('users').doc(targetUid).collection('notifications').doc();
                    var notifData = {
                        type: 'save_spot_request',
                        fromUid: currentUser.uid,
                        fromUsername: senderName,
                        message: notifMessage,
                        timestamp: Date.now(),
                        read: false,
                        requestId: spotRequestId
                    };
                    return notifRef.set(notifData).then(function () {
                        if (typeof NotificationsManager !== 'undefined' && NotificationsManager.sendPush) {
                            return NotificationsManager.sendPush(targetUid, {
                                title: 'CheeseMate - שמור לי מקום!',
                                body: notifMessage,
                                icon: '/icons/android-chrome-192x192.png',
                                badge: '/icons/favicon-32x32.png',
                                url: '/?tab=friends',
                                tag: spotRequestId
                            });
                        }
                    });
                });

                return Promise.all(notifPromises);
            }).then(function () {
                saveSpotBtn.removeClass('btn-primary').addClass('btn-success')
                    .html('<i class="fas fa-check ml-2"></i> <span>בקשה נשלחה!</span>');
            }).catch(function (err) {
                console.error('Error sending save a spot request:', err);
                alert('שגיאה בשליחת הבקשה: ' + (err.message || err));
                saveSpotBtn.prop('disabled', false).removeClass('disabled')
                    .html('<i class="fas fa-chair ml-2"></i> <span>שמור לי מקום!</span>');
            });
        });

        BootstrapDialog.show({
            title: $('<span class="d-flex align-items-center"><i class="fas fa-heart text-danger ml-2"></i> חברים באירוע זה (' + friends.length + ')</span>'),
            message: modalContent,
            buttons: [{
                label: 'סגור',
                cssClass: 'btn-secondary',
                action: function (dialog) {
                    dialog.close();
                }
            }]
        });
    }

    function afterEventRender(event, element) {
        var that = this;

        if (that.printStyleHackWaitingForEvent) {
            updateDynamicSizes(that);
            that.printStyleHackWaitingForEvent = false;
        }

        if (event.selected) {
            element.addClass('calendar-item-selected');
        } else {
            element.addClass('calendar-item-unselected');

            if (event.courseNumber !== null) {
                var sameType = $('.calendar-item-course-' + event.courseNumber + '-type-' + getEventLessonType(event), this.element)
                    .not('.calendar-item-course-' + event.courseNumber + '-lesson-' + event.lessonData['מס.']);
                if (sameType.length === 0) {
                    element.addClass('calendar-item-last-choice');
                }

                if (!this.readonly && !event.temporary) {
                    element.append('<div class="calendar-item-unselected-hide-button">הסתר</div>');
                }
            }
        }

        if ((event.courseNumber !== null || event.isAvailableSlot) && that.eventFriendCounts) {
            var eventKey = event.isAvailableSlot ?
                event.slotKey :
                (event.courseNumber + '.' + getEventLessonType(event) + '.' + (event.lessonData ? event.lessonData['מס.'] : ''));
            var eventFriendData = that.eventFriendCounts[eventKey];
            var hasFriendsCount = Boolean(eventFriendData && eventFriendData.count > 0);
            var isSharedWithMe = Boolean(eventFriendData && eventFriendData.sharedWithMe && event.selected);

            if (hasFriendsCount || isSharedWithMe) {
                var badgesContainer = $('<div class="calendar-item-badges-container"></div>');

                if (hasFriendsCount) {
                    var namesSuffix = '';
                    if (eventFriendData.names && eventFriendData.names.length > 0) {
                        if (eventFriendData.names.length <= 3) {
                            namesSuffix = ': ' + eventFriendData.names.join(', ');
                        } else {
                            namesSuffix = ': ' + eventFriendData.names.slice(0, 3).join(', ') + ' ועוד ' + (eventFriendData.names.length - 3);
                        }
                    }
                    var tooltipText;
                    if (event.selected) {
                        tooltipText = (eventFriendData.count === 1) ?
                            ('חבר אחד איתך באירוע זה' + namesSuffix + ' (לחץ להצגת הרשימה)') :
                            (eventFriendData.count + ' חברים איתך באירוע זה' + namesSuffix + ' (לחץ להצגת הרשימה)');
                    } else {
                        tooltipText = (eventFriendData.count === 1) ?
                            ('חבר אחד באירוע זה' + namesSuffix + ' (לחץ להצגת הרשימה)') :
                            (eventFriendData.count + ' חברים באירוע זה' + namesSuffix + ' (לחץ להצגת הרשימה)');
                    }

                    var badge = $('<span class="calendar-item-friend-badge">' +
                        '<i class="fas fa-heart"></i> ' +
                        '<span class="calendar-item-friend-badge-count">' + eventFriendData.count + '</span>' +
                        '</span>');
                    badge.prop('title', tooltipText)
                        .attr('data-toggle', 'tooltip')
                        .tooltip({
                            placement: 'top',
                            trigger: 'hover',
                            container: 'body'
                        })
                        .click(function (e) {
                            e.stopPropagation();
                            e.preventDefault();
                            badge.tooltip('hide');
                            showEventFriendsModal(that, event, eventFriendData);
                        });
                    badgesContainer.append(badge);
                }

                if (isSharedWithMe) {
                    var sharedBadge = $('<span class="calendar-item-shared-me-badge">' +
                        '<i class="fas fa-user"></i>' +
                        '</span>');
                    sharedBadge.prop('title', 'אירוע משותף איתך')
                        .attr('data-toggle', 'tooltip')
                        .tooltip({
                            placement: 'top',
                            trigger: 'hover',
                            container: 'body'
                        })
                        .click(function (e) {
                            e.stopPropagation();
                            e.preventDefault();
                        });
                    badgesContainer.append(sharedBadge);
                }

                element.append(badgesContainer);
            }
        }
    }

    function onWindowResize() {
        var that = this;

        updateDynamicSizes(that);
    }

    CourseCalendar.prototype.addCourse = function (course) {
        var that = this;

        var schedule = that.courseManager.getSchedule(course);
        if (schedule.length === 0) {
            return;
        }

        var calendar = that.element;

        var lessonsAdded = {};
        var events = [];
        var conflictedIds = {};

        for (var i = 0; i < schedule.length; i++) {
            var lesson = schedule[i];
            if (lessonsAdded[lesson['מס.']] && lessonsAdded[lesson['מס.']] !== lesson['קבוצה']) {
                continue;
            }

            var event = makeLessonEvent(that, course, lesson);

            var conflictCount = countEventConflicts(event);
            if (conflictCount > 0) {
                if (!conflictedIds[event.id]) {
                    conflictedIds[event.id] = 0;
                }
                conflictedIds[event.id] += conflictCount;
            }

            events.push(event);

            lessonsAdded[lesson['מס.']] = lesson['קבוצה'];
        }

        for (i = 0; i < events.length; i++) {
            if (conflictedIds[events[i].id]) {
                var weeks = conflictedIds[events[i].id];
                events[i].start.add(7 * weeks, 'days');
                events[i].end.add(7 * weeks, 'days');
            }
        }

        calendar.fullCalendar('renderEvents', events);

        if (Object.keys(conflictedIds).length > 0 && getCourseConflictedStatus(calendar, course)) {
            that.onCourseConflictedStatusChanged(course, true);
        }

        updateCalendarMaxDayAndTime(calendar);
        updateAvailableSlots(that);

        function countEventConflicts(event) {
            var count = 0;
            calendar.fullCalendar('clientEvents', function (cbEvent) {
                if (cbEvent.courseNumber !== null && cbEvent.selected && areEventsOverlapping(cbEvent, event)) {
                    count++;
                }
                return false;
            });
            return count;
        }
    };

    CourseCalendar.prototype.removeCourse = function (course) {
        var that = this;
        var calendar = that.element;

        // Show conflicting events which can now be selected.
        var conflictedIds = {};

        var conflictedEvents = calendar.fullCalendar('clientEvents', function (event) {
            if (event.courseNumber !== null && event.courseNumber !== course && isConflicted(event, course)) {
                if (!conflictedIds[event.id]) {
                    conflictedIds[event.id] = 1;
                    return true;
                }
                conflictedIds[event.id]++;
                return false;
            }

            return false;
        });

        var conflictedCourses = {};

        for (var i = 0; i < conflictedEvents.length; i++) {
            var weeks = conflictedIds[conflictedEvents[i].id];
            conflictedEvents[i].start.add(-7 * weeks, 'days');
            conflictedEvents[i].end.add(-7 * weeks, 'days');
            conflictedCourses[conflictedEvents[i].courseNumber] = true;
        }

        updateLessonEvents(calendar, conflictedEvents);
        calendar.fullCalendar('removeEvents', function (event) {
            return event.courseNumber === course;
        });

        Object.keys(conflictedCourses).forEach(function (conflictedCourse) {
            var conflicted = getCourseConflictedStatus(calendar, conflictedCourse);
            that.onCourseConflictedStatusChanged(conflictedCourse, conflicted);
        });

        updateCalendarMaxDayAndTime(calendar);
        updateAvailableSlots(that);

        // True if the event cannot be selected because of the given course.
        function isConflicted(event, course) {
            var conflictingEvent = calendar.fullCalendar('clientEvents', function (cbEvent) {
                return cbEvent.courseNumber === course && cbEvent.selected && areEventsOverlapping(cbEvent, event);
            });

            return conflictingEvent.length > 0;
        }
    };

    CourseCalendar.prototype.previewCourse = function (course) {
        var that = this;
        var calendar = that.element;

        var conflictedEvents = calendar.fullCalendar('clientEvents', function (event) {
            return event.courseNumber === course && event.start.week() > 1;
        });

        var temporaryEvents = [];

        for (var i = 0; i < conflictedEvents.length; i++) {
            var conf = conflictedEvents[i];
            var temp = {
                id: 'temp_' + conf.id,
                title: conf.title,
                start: conf.start.clone().week(1),
                end: conf.end.clone().week(1),
                backgroundColor: conf.backgroundColor,
                textColor: conf.textColor,
                borderColor: conf.borderColor,
                className: conf.className,
                courseNumber: conf.courseNumber,
                lessonData: conf.lessonData,
                selected: conf.selected,
                temporary: true,
                editable: false
            };

            temporaryEvents.push(temp);
        }

        calendar.fullCalendar('renderEvents', temporaryEvents);

        $('.calendar-item-course-' + course, this.element).addClass('calendar-item-previewed');

        if (conflictedEvents.length > 0) {
            updateCalendarMaxDayAndTime(calendar);
        }
    };

    CourseCalendar.prototype.unpreviewCourse = function (course) {
        var that = this;
        var calendar = that.element;

        that.element.find('.calendar-item-friend-badge[data-toggle="tooltip"]').tooltip('hide');

        var removed = 0;

        calendar.fullCalendar('removeEvents', function (event) {
            if (event.temporary && event.courseNumber === course) {
                removed++;
                return true;
            } else {
                return false;
            }
        });

        $('.calendar-item-course-' + course, this.element).removeClass('calendar-item-previewed');

        if (removed > 0) {
            updateCalendarMaxDayAndTime(calendar);
        }
    };

    CourseCalendar.prototype.loadSavedSchedule = function (schedule, customEvents) {
        var that = this;
        var calendar = that.element;

        calendar.fullCalendar('removeEvents');

        var events = [];
        Object.keys(schedule).forEach(function (course) {
            events = events.concat(initCreateCourseEvents(that, course));
        });

        Object.keys(schedule).forEach(function (course) {
            var lessons = schedule[course];
            Object.keys(lessons).forEach(function (lessonType) {
                var lessonNumber = lessons[lessonType];
                initSelectLesson(events, course, lessonType, lessonNumber);
            });
        });

        Object.keys(customEvents).forEach(function (eventId) {
            var eventData = customEvents[eventId];
            var start = calendar.fullCalendar('getCalendar').moment(eventData.start);
            var end = calendar.fullCalendar('getCalendar').moment(eventData.end);
            events.push(makeCustomEvent(that, 'custom_event_' + eventId, eventData.title, start, end));
        });

        calendar.fullCalendar('renderEvents', events);
        updateCalendarMaxDayAndTime(calendar);
        updateAvailableSlots(that);

        Object.keys(schedule).forEach(function (course) {
            if (getCourseConflictedStatus(calendar, course)) {
                that.onCourseConflictedStatusChanged(course, true);
            }

            var lessonTypesHidden = getCourseHiddenLessonTypes(calendar, course, that.courseManager);
            if (lessonTypesHidden.length > 0) {
                that.onLessonTypesHidden(course, lessonTypesHidden);
            }
        });
    };

    CourseCalendar.prototype.saveAsIcs = function (icsCal, dateFrom, dateTo, daysOff) {
        var that = this;
        var calendar = that.element;

        var dateFromArray = dateFrom.split('-');
        var dateFromObject = {
            year: parseInt(dateFromArray[0], 10),
            month: parseInt(dateFromArray[1], 10) - 1,
            date: parseInt(dateFromArray[2], 10)
        };

        var until = moment.utc(dateTo + 'T00:00:00').add(1, 'days').format();
        var rrule = {freq: 'WEEKLY', until: until};

        // Pre-group days off by day of week (0=Sunday, 6=Saturday).
        var daysOffByDay = {};
        if (daysOff) {
            daysOff.forEach(function (dateStr) {
                var parts = dateStr.split('-');
                var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                var day = d.getDay();
                if (!daysOffByDay[day]) {
                    daysOffByDay[day] = [];
                }
                daysOffByDay[day].push(d);
            });
        }

        var count = 0;

        calendar.fullCalendar('clientEvents', function (event) {
            if (event.isAvailableSlot) {
                return false;
            }
            if (event.start.week() === 1 && event.selected) {
                var subject = '';
                var description = '';
                var location = '';
                if (event.courseNumber !== null) {
                    var general = that.courseManager.getGeneralInfo(event.courseNumber);
                    var lesson = event.lessonData;

                    subject = that.courseManager.getLessonTypeAndNumber(lesson);
                    subject += ' - ' + general['שם מקצוע'];

                    description = '';
                    if (lesson['מרצה/מתרגל']) {
                        description = lesson['מרצה/מתרגל'];
                    }

                    location = '';
                    if (lesson['בניין']) {
                        location = lesson['בניין'];
                        if (lesson['חדר']) {
                            location += ' ' + lesson['חדר'];
                        }
                    }
                } else {
                    subject = event.title.replace(/\n/g, ', ');
                }

                var begin = event.start.clone().set(dateFromObject);
                var eventDay = event.start.day();

                // If setting the day will move us to the past, add 7 days
                // to move forward to the next week.
                if (eventDay < begin.day()) {
                    begin.add(7, 'days');
                }

                begin.day(eventDay);
                var end = event.end.clone().add(begin.diff(event.start), 'milliseconds');

                // https://stackoverflow.com/a/667274
                description = description.replace(/\n/g, '\\n');

                // Causes timezone to be added to the formatted string,
                // fixes a time shift issue in Safari.
                // https://stackoverflow.com/q/54210749
                begin.local();
                end.local();

                icsCal.addEvent(subject, description, location, begin.format(), end.format(), rrule, daysOffByDay[eventDay]);
                count++;
            }

            return false;
        });

        return count;
    };

    CourseCalendar.prototype.setEventFriendCounts = function (countsMap) {
        var that = this;
        that.eventFriendCounts = countsMap || {};
        that.element.find('.calendar-item-friend-badge[data-toggle="tooltip"], .calendar-item-shared-me-badge[data-toggle="tooltip"]').tooltip('hide');
        that.element.fullCalendar('rerenderEvents');
    };

    CourseCalendar.prototype.removeAll = function () {
        var that = this;
        var calendar = that.element;

        calendar.find('.calendar-item-friend-badge[data-toggle="tooltip"], .calendar-item-shared-me-badge[data-toggle="tooltip"]').tooltip('hide');
        calendar.fullCalendar('removeEvents');

        updateCalendarMaxDayAndTime(calendar);
    };

    CourseCalendar.prototype.setShowAvailableSlots = function (show) {
        this.showAvailableSlots = !!show;
        updateAvailableSlots(this);
    };

    CourseCalendar.prototype.previewAvailableSlots = function () {
        $('.calendar-item-available-slot', this.element).addClass('calendar-item-previewed');
    };

    CourseCalendar.prototype.unpreviewAvailableSlots = function () {
        this.element.find('.calendar-item-available-slot .calendar-item-friend-badge[data-toggle="tooltip"]').tooltip('hide');
        $('.calendar-item-available-slot', this.element).removeClass('calendar-item-previewed');
    };

    CourseCalendar.prototype.setReadonly = function (readonly) {
        var that = this;
        that.readonly = !!readonly;
        that.element.fullCalendar('option', 'selectable', !that.readonly);
        that.element.fullCalendar('option', 'editable', false);
        that.element.fullCalendar('clientEvents', function (ev) {
            if (ev.courseNumber === null && !ev.isAvailableSlot) {
                ev.editable = !that.readonly;
            }
        });
        that.element.fullCalendar('rerenderEvents');
    };

    CourseCalendar.prototype.getFirestoreDb = function () {
        if (this.firestoreDb) {
            return this.firestoreDb;
        }
        if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0 && typeof firebase.firestore === 'function') {
            this.firestoreDb = firebase.firestore();
            return this.firestoreDb;
        }
        return null;
    };

    return CourseCalendar;
})();
