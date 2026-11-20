'use strict';

/* global introJs, ColorHash, BootstrapDialog, ics, JsDiff, firebase, firebaseui, gtag */
/* global CourseManager, CourseSelect, CourseButtonList, CourseExamInfo, CourseCalendar, CourseFeedback, PersonalArea, NotificationsManager */
/* global courses_from_rishum, availableSemesters, currentSemester, scheduleSharingUserId */

(function () {
    var courseManager = new CourseManager(courses_from_rishum);
    var colorHash = new ColorHash();
    var firestoreDb = null;
    var firebaseStorage = null;
    var viewingSharedSchedule = false;
    var viewingFriendUid = null;
    var viewingFriendName = null;
    var previewingFromSelectControl = null;
    var stopScheduleWatching = null;
    var stopCourseStudentCountsWatching = null;
    var lastSemesterDocsSnapshot = null;
    var currentSavedSession = {}, savedSessionForUndo = null, savedSessionForRedo = null;
    var ownSavedSession = null;
    var metadataDiff = {};

    // UI components.
    var loginDialog = null;
    var firebaseUI = null;
    var firebaseUIConfig = null;
    var courseSelect = null;
    var courseButtonList = null;
    var courseExamInfo = null;
    var courseCalendar = null;
    var personalArea = null;
    var notificationsManager = null;

    if (!crawlersInfo()) {
        cheeseforkInit();
    }

    function cheeseforkInit() {
        // Use overlayScrollbars only if the scrollbar has width. On desktop it
        // usually does, on mobile it usually doesn't. It can be a very small
        // non-zero number such as 0.0002 as well, only consider significant
        // width.
        if (getScrollBarWidth() > 0.5) {
            $('body').overlayScrollbars({ }).removeClass('os-host-rtl');
        }

        $('[data-toggle="tooltip"]').tooltip();

        viewingSharedSchedule = scheduleSharingUserId ? true : false;

        navbarInit();

        if (!viewingSharedSchedule) {
            courseSelect = new CourseSelect($('#course-select'), {
                courseManager: courseManager,
                onItemAdd: function (course) {
                    try {
                        if (!courseButtonList.isCourseInList(course)) {
                            courseButtonList.addCourse(course);
                            courseCalendar.addCourse(course);
                            selectedCourseSave(course);
                            updateGeneralInfoLine();
                            courseExamInfo.renderCourses(courseButtonList.getCourseNumbers(true));
                            // Can't apply filter inside onItemAdd since it changes the select contents.
                            setTimeout(function () {
                                if (courseSelect && typeof courseSelect.filterApply === 'function') {
                                    courseSelect.filterApply();
                                }
                            }, 0);
                        }
                    } catch (err) {
                        console.error('Error adding course:', err);
                    }
                },
                onDropdownItemActivate: function (course) {
                    previewingFromSelectControl = course;

                    if (!courseButtonList.isCourseInList(course)) {
                        courseCalendar.addCourse(course);
                        courseExamInfo.renderCourses(courseButtonList.getCourseNumbers(true).concat([course]));
                    }
                    courseExamInfo.setHighlighted(course);
                    courseCalendar.previewCourse(course);
                    courseButtonList.setFloatingCourseInfo(course);
                },
                onDropdownItemDeactivate: function (course) {
                    if (!courseButtonList.isCourseInList(course)) {
                        courseCalendar.removeCourse(course);
                        courseExamInfo.renderCourses(courseButtonList.getCourseNumbers(true));
                    } else {
                        // Remove highlight
                        courseExamInfo.removeHighlighted(course);
                        courseCalendar.unpreviewCourse(course);
                    }

                    previewingFromSelectControl = null;
                },
                getSelectedCoursesForFilter: function () {
                    return courseButtonList.getCourseNumbers(true);
                }
            });
        } else {
            $('#top-navbar-home').removeClass('d-none');
            $('#top-navbar-share').addClass('d-none');
            $('#top-navbar-semester').addClass('d-none');
            $('#course-select').hide();
        }

        courseButtonList = new CourseButtonList($('#course-button-list'), {
            courseManager: courseManager,
            colorGenerator: courseColorGenerator,
            readonly: viewingSharedSchedule,
            onHoverIn: function (course) {
                courseExamInfo.setHovered(course);
                if (previewingFromSelectControl) {
                    courseCalendar.unpreviewCourse(previewingFromSelectControl);
                }
                courseCalendar.previewCourse(course);
            },
            onHoverOut: function (course) {
                courseExamInfo.removeHovered(course);
                courseCalendar.unpreviewCourse(course);
                if (previewingFromSelectControl) {
                    courseCalendar.previewCourse(previewingFromSelectControl);
                }
            },
            onEnableCourse: function (course) {
                courseCalendar.addCourse(course);
                courseCalendar.previewCourse(course);
                selectedCourseSave(course);
                updateGeneralInfoLine();
                courseExamInfo.renderCourses(courseButtonList.getCourseNumbers(true));
                courseSelect.filterApply();
            },
            onDisableCourse: function (course) {
                courseCalendar.removeCourse(course);
                selectedCourseUnsave(course);
                updateGeneralInfoLine();
                courseExamInfo.renderCourses(courseButtonList.getCourseNumbers(true));
                courseSelect.filterApply();
            },
            onReorder: coursesOrderSave,
            onToggleAvailableSlots: function (show) {
                courseCalendar.setShowAvailableSlots(show);
            },
            onAvailableSlotsHoverIn: function () {
                if (previewingFromSelectControl) {
                    courseCalendar.unpreviewCourse(previewingFromSelectControl);
                }
                courseCalendar.previewAvailableSlots();
            },
            onAvailableSlotsHoverOut: function () {
                courseCalendar.unpreviewAvailableSlots();
                if (previewingFromSelectControl) {
                    courseCalendar.previewCourse(previewingFromSelectControl);
                }
            }
        });

        courseExamInfo = new CourseExamInfo($('#course-exam-info'), {
            courseManager: courseManager,
            colorGenerator: courseColorGenerator,
            onHoverIn: function (course) {
                // The exam info is pinned to the bottom of the sidebar, which stretches with the
                // calendar. Keep it in place so that a preview doesn't move it from under the pointer.
                var wrapper = $('#course-exam-info-wrapper');
                wrapper.css('flex', '0 0 ' + wrapper.outerHeight() + 'px');

                courseButtonList.setHovered(course);
                if (previewingFromSelectControl) {
                    courseCalendar.unpreviewCourse(previewingFromSelectControl);
                }
                courseCalendar.previewCourse(course);
            },
            onHoverOut: function (course) {
                courseButtonList.removeHovered(course);
                courseCalendar.unpreviewCourse(course);
                if (previewingFromSelectControl) {
                    courseCalendar.previewCourse(previewingFromSelectControl);
                }

                $('#course-exam-info-wrapper').css('flex', '1');
            }
        });

        courseCalendar = new CourseCalendar($('#course-calendar'), {
            firestoreDb: firestoreDb,
            courseManager: courseManager,
            colorGenerator: courseColorGenerator,
            readonly: viewingSharedSchedule,
            onCourseHoverIn: function (course) {
                courseButtonList.setHovered(course);
                courseExamInfo.setHovered(course);
            },
            onCourseHoverOut: function (course) {
                courseButtonList.removeHovered(course);
                courseExamInfo.removeHovered(course);
            },
            onCourseConflictedStatusChanged: function (course, conflicted) {
                if (conflicted) {
                    courseButtonList.setConflicted(course);
                } else {
                    courseButtonList.removeConflicted(course);
                }
            },
            onLessonTypesHidden: function (course, lessonTypesHidden) {
                courseButtonList.setLessonTypesHidden(course, lessonTypesHidden);
            },
            onLessonSelected: function (course, lessonNumber, lessonType) {
                try {
                    selectedLessonSave(course, lessonNumber, lessonType);
                } catch (err) {
                    console.error('Error in onLessonSelected:', err);
                }
            },
            onLessonUnselected: function (course, lessonNumber, lessonType) {
                try {
                    selectedLessonUnsave(course, lessonNumber, lessonType);
                } catch (err) {
                    console.error('Error in onLessonUnselected:', err);
                }
            },
            onCustomEventAdded: function (eventId, eventData) {
                customEventSave(eventId, eventData);
            },
            onCustomEventUpdated: function (eventId, eventData) {
                customEventSave(eventId, eventData);
            },
            onCustomEventRemoved: function (eventId) {
                customEventUnsave(eventId);
            },
            onAvailableSlotHoverIn: function () {
                courseButtonList.setAvailableSlotsHovered();
            },
            onAvailableSlotHoverOut: function () {
                courseButtonList.removeAvailableSlotsHovered();
            }
        });

        $('#top-navbar-supported-content').removeClass('top-navbar-content-uninitialized');

        $('#footer-semester-name').text(semesterFriendlyName(currentSemester));
        $('#footer-semester').removeClass('d-none');

        $('#right-content-bar').removeClass('invisible');

        if (viewingSharedSchedule) {
            firebaseInit();
            firebase.auth().onAuthStateChanged(function (user) {
                if (user && personalArea) {
                    personalArea.onUserSignedIn(user);
                }
                recomputeCourseStudentCounts();
            });
            watchSharedSchedule(function () {
                $('#page-loader').hide();
            });
        } else {
            var firebaseAuthUIInitialized = false;

            if (typeof firebase !== 'undefined') {
                try {
                    firebaseInit();
                    firebaseAuthUIInit(function () {
                        watchSavedSchedule(function () {
                            $('#page-loader').hide();
                            showExtraContentOnLoad();
                        });
                    });
                    firebaseAuthUIInitialized = true;
                } catch (e) {
                    // Firebase UI doesn't work on Edge/IE in private mode.
                    // Will fall back to offline mode.
                }
            }

            if (!firebaseAuthUIInitialized) {
                watchSavedSchedule(function () {
                    $('#page-loader').hide();
                    showExtraContentOnLoad();
                });
            }
        }
    }

    function courseColorGenerator(course) {
        var str = courseManager.toOldCourseNumber(course);
        // Fixup: both 114036 and 114246 get a green color, and both are taken at the same semester.
        // So here we cause the color of 114246 to be different.
        // Similar fixup: pink 124503, 124708 and 134019.
        // Similar fixup: green 334222 and 336537.
        // Similar fixup: green 034055 and 114052.
        var coursePrefixForHashCalc = {
            '114246': 'a',
            '124708': 'c',
            '134019': 'a',
            '336537': 'a',
            '034055': 'a',
        };
        if (coursePrefixForHashCalc[str]) {
            str = coursePrefixForHashCalc[str] + str;
        }
        return colorHash.hex(str);
    }

    function showExtraContentOnLoad() {
        return showIntro() || showCourseFeedbackPopup() || showThursdayGraphPopup() || showTechnionScansPopup();
    }

    function showIntro() {
        try {
            var dontShowDate = localStorage.getItem('dontShowIntro');
            if (dontShowDate) {
                return false;
            }
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        if (courseButtonList.getCourseNumbers(true).length > 0) {
            try {
                localStorage.setItem('dontShowIntro', Date.now().toString());
            } catch (e) {
                // localStorage is not available in IE/Edge when running from a local file.
            }
            return false;
        }

        introJs().setOptions({
            nextLabel: 'הבא',
            prevLabel: 'קודם',
            skipLabel: 'דלג',
            doneLabel: 'בואו נתחיל',
            disableInteraction: true,
            exitOnOverlayClick: false,
            showStepNumbers: false,
            scrollToElement: false,
            helperElementPadding: 0
        }).onexit(function () {
            try {
                localStorage.setItem('dontShowIntro', Date.now().toString());
            } catch (e) {
                // localStorage is not available in IE/Edge when running from a local file.
            }
        }).start();

        return true;
    }

    function showCourseFeedbackPopup() {
        var now = Date.now();

        var fromDate = new Date(availableSemesters[currentSemester].start);
        fromDate.setDate(fromDate.getDate() - 7);

        var toDate = new Date(availableSemesters[currentSemester].start);
        toDate.setDate(toDate.getDate() + 7);

        // If the semester is starting, suggest to give feedback on previous semesters.
        if (now > fromDate && now < toDate) {
            return showCourseFeedbackPopupPrevSemesters();
        }

        fromDate = new Date(availableSemesters[currentSemester].end);
        // Add several days to end date for a late notification (allow to do some exams).
        fromDate.setDate(fromDate.getDate() + 7);

        // If the semester ended, suggest to leave feedback.
        if (now > fromDate) {
            return showCourseFeedbackPopupThisSemester();
        }

        return false;
    }

    function showCourseFeedbackPopupPrevSemesters() {
        try {
            var dontShowDate = localStorage.getItem('dontShowPrevCourseFeedbackPopup_' + currentSemester);
            if (dontShowDate) {
                return false;
            }
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        var prevSemesters = Object.keys(availableSemesters).sort().reverse();
        prevSemesters = prevSemesters.slice(prevSemesters.indexOf(currentSemester) + 1);
        prevSemesters = prevSemesters.slice(0, 3);

        var prevSemesterLinks = $('<div>');
        prevSemesters.forEach(function (semester) {
            var link = $('<a>', {
                href: '?semester=' + encodeURIComponent(semester),
                text: semesterFriendlyName(semester)
            });
            prevSemesterLinks.append(link, '<br>');
        });

        prevSemesterLinks = prevSemesterLinks.html();

        BootstrapDialog.show({
            title: 'פרסום חוות דעת עבור סמסטרים קודמים',
            message: '<div>' +
                    'זוכרים את הפעם האחרונה שבה הרכבתם מערכת? את התחושה שהמידע היבש על הקורסים לא מספיק? את החיפושים אחרי מידע נוסף והשאלות בפייסבוק?<br>' +
                    '<br>' +
                    'עכשיו תורכם לתרום מניסיונכם לדורות הבאים, והפעם אפשר לעשות את זה ממש פה! עברו לסמסטרים הקודמים והשאירו חוות דעת על קורסים שעשיתם:' +
                    '<br>' +
                    prevSemesterLinks +
                    '<div class="row text-center my-4">' +
                        '<div class="col-3"><i class="fas fa-3x fa-thumbs-up"></i></div>' +
                        '<div class="col-3"><i class="fas fa-3x fa-thumbs-down"></i></div>' +
                        '<div class="col-3"><i class="fas fa-3x fa-feather-alt"></i></div>' +
                        '<div class="col-3"><i class="fas fa-3x fa-dumbbell"></i></div>' +
                    '</div>' +
                '</div>' +
                '<div class="form-check">' +
                    '<input class="form-check-input" type="checkbox" id="dont-show-course-feedback-popup"> ' +
                    '<label class="form-check-label" for="dont-show-course-feedback-popup">' +
                    'אל תציג את ההודעה שוב' +
                    '</label>' +
                '</div>',
            buttons: [{
                label: 'סגור',
                action: function (dialog) {
                    dialog.close();
                }
            }],
            onhide: function (dialog) {
                if (document.getElementById('dont-show-course-feedback-popup').checked) {
                    gtag('event', 'course-feedback-prev-dont-show');

                    try {
                        localStorage.setItem('dontShowPrevCourseFeedbackPopup_' + currentSemester, Date.now().toString());
                    } catch (e) {
                        // localStorage is not available in IE/Edge when running from a local file.
                    }
                }
            }
        });

        return true;
    }

    function showCourseFeedbackPopupThisSemester() {
        try {
            var dontShowDate = localStorage.getItem('dontShowThisCourseFeedbackPopup_' + currentSemester);
            if (dontShowDate) {
                return false;
            }
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        var courseNumbers = courseButtonList.getCourseNumbers(true);
        if (courseNumbers.length === 0) {
            return false;
        }

        var courses = courseNumbers.map(function (course) {
            return {
                course: courseManager.toNewCourseNumber(course),
                title: courseManager.getTitle(course)
            };
        });

        var courseFeedback = new CourseFeedback(null, {});
        courseFeedback.endOfSemesterFeedbackDialog(courses, {
            dialogHtml: '<div>' +
                    'זוכרים את הפעם האחרונה שבה הרכבתם מערכת? את התחושה שהמידע היבש על הקורסים לא מספיק? את החיפושים אחרי מידע נוסף והשאלות בפייסבוק?<br>' +
                    '<br>' +
                    'עכשיו תורכם לתרום מניסיונכם לדורות הבאים, והפעם אפשר לעשות את זה ממש פה!' +
                '</div>' +
                '<div class="form-check my-3">' +
                    '<input class="form-check-input" type="checkbox" id="dont-show-course-feedback-popup"> ' +
                    '<label class="form-check-label" for="dont-show-course-feedback-popup">' +
                    'אל תציג את ההודעה שוב' +
                    '</label>' +
                '</div>',
            postHtml: null,
            onHide: function (dialog) {
                if (document.getElementById('dont-show-course-feedback-popup').checked) {
                    gtag('event', 'course-feedback-this-dont-show');

                    try {
                        localStorage.setItem('dontShowThisCourseFeedbackPopup_' + currentSemester, Date.now().toString());
                    } catch (e) {
                        // localStorage is not available in IE/Edge when running from a local file.
                    }
                } else {
                    try {
                        localStorage.removeItem('dontShowThisCourseFeedbackPopup_' + currentSemester);
                    } catch (e) {
                        // localStorage is not available in IE/Edge when running from a local file.
                    }
                }
            },
            onSharingDone: function () {
                gtag('event', 'course-feedback-this-shared');

                try {
                    localStorage.setItem('dontShowThisCourseFeedbackPopup_' + currentSemester, Date.now().toString());
                } catch (e) {
                    // localStorage is not available in IE/Edge when running from a local file.
                }
            }
        });

        return true;
    }

    function showThursdayGraphPopup() {
        if (new Date() < new Date('2019-05-09T08:00:00')) {
            // Don't show before the first graph is available.
            return false;
        }

        try {
            var nextShowDate = localStorage.getItem('nextShowThursdayGraphPopup');
            if (nextShowDate && Date.now() < nextShowDate) {
                return false;
            }
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        BootstrapDialog.show({
            title: 'הגרף השבועי',
            message: 'בכל יום חמישי אנחנו מפרסמים בעמוד הפייסבוק שלנו גרף מעניין שקשור למקצועות בטכניון.<br>' +
                '<br>' +
                '<div class="form-check">' +
                    '<input class="form-check-input" type="checkbox" id="dont-show-thursday-graph-popup"> ' +
                    '<label class="form-check-label" for="dont-show-thursday-graph-popup">' +
                    'אל תציג את ההודעה פעם בשבוע' +
                    '</label>' +
                '</div>' +
                '<br>' +
                '<div class="facebook-iframe-container"></div>',
            onshown: function (dialog) {
                var modalBody = dialog.getModalBody();
                var width = Math.floor(modalBody.width());
                var height = 400;
                var frameSrc = 'https://www.facebook.com/plugins/page.php?href=https%3A%2F%2Fwww.facebook.com%2Fcheesefork.technion%2F&tabs=timeline' +
                    '&width=' + width + '&height=' + height + '&small_header=true&adapt_container_width=true&hide_cover=false&show_facepile=true&appId=863730240682785';
                var frameElem = $('<iframe style="border:none;overflow:hidden" scrolling="no" frameborder="0" allowTransparency="true" allow="encrypted-media"></iframe>')
                    .attr('src', frameSrc).width(width).height(height);
                modalBody.find('.facebook-iframe-container').html(frameElem);
            },
            buttons: [{
                label: 'סגור',
                action: function (dialog) {
                    dialog.close();
                }
            }],
            onhide: function (dialog) {
                var nextShowDate = new Date();

                if (document.getElementById('dont-show-thursday-graph-popup').checked) {
                    gtag('event', 'thursday-graph-dont-show');
                    nextShowDate.setFullYear(nextShowDate.getFullYear() + 1);
                } else {
                    // Advance to the next Thursday 08:00.
                    if (nextShowDate.getHours() >= 8) {
                        nextShowDate.setDate(nextShowDate.getDate() + 1);
                    }
                    nextShowDate.setHours(8, 0, 0, 0);
                    while (nextShowDate.getDay() !== 4) {
                        nextShowDate.setDate(nextShowDate.getDate() + 1);
                    }
                }

                try {
                    localStorage.setItem('nextShowThursdayGraphPopup', nextShowDate.valueOf().toString());
                } catch (e) {
                    // localStorage is not available in IE/Edge when running from a local file.
                }
            }
        });

        return true;
    }

    function showTechnionScansPopup() {
        var inSemesterPeriod = Object.keys(availableSemesters).some(function (semester) {
            var now = Date.now();
            var item = availableSemesters[semester];
            var startDate = new Date(item.start);
            var endDate = new Date(item.end);
            // Subtract several days from end date for an early notification.
            endDate.setDate(endDate.getDate() - 7);
            return now >= startDate && now <= endDate;
        });
        if (inSemesterPeriod) {
            return false;
        }

        try {
            var dontShowDate = localStorage.getItem('dontShowTechnionScansPopup');
            if (dontShowDate) {
                var days = (Date.now() - parseInt(dontShowDate, 10)) / (24 * 3600 * 1000);
                if (days <= 30) {
                    return false;
                }
            }
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        BootstrapDialog.show({
            title: 'סריקות לקראת המבחנים',
            message: '<a href="https://scans.cheesefork.cf/" target="_blank" rel="noopener" onclick="gtag(\'event\', \'scans-click-logo\')">' +
                    '<img src="https://scans.cheesefork.cf/scanner_technion.png" width="30%" class="mx-auto d-block">' +
                '</a><br>' +
                'לומדים למבחנים? (אם לא, אולי אתם צריכים להתחיל 🙂)<br>' +
                'מחפשים סריקות של סטודנטים מסמסטרים קודמים ללמוד מהם?<br>' +
                'קיבלתם ציון טוב, ויש לכם סריקות שיכולות לעזור לאחרים?<br>' +
                '<br>' +
                'אתם מוזמנים ' +
                    '<a href="https://scans.cheesefork.cf/" target="_blank" rel="noopener" onclick="gtag(\'event\', \'scans-click-link\')">להיכנס למערכת הסריקות</a>' +
                    ', להיעזר ולעזור.<br>' +
                'בהצלחה במבחנים!<br>' +
                '<br>' +
                '<div class="form-check">' +
                    '<input class="form-check-input" type="checkbox" id="dont-show-technion-scans-popup"> ' +
                    '<label class="form-check-label" for="dont-show-technion-scans-popup">' +
                    'אל תציג את ההודעה שוב' +
                    '</label>' +
                '</div>',
            buttons: [{
                label: 'מעבר למערכת הסריקות',
                cssClass: 'btn-primary',
                action: function (dialog) {
                    gtag('event', 'scans-click-button');

                    var win = window.open('https://scans.cheesefork.cf/', '_blank', 'noopener');
                    if (win) {
                        win.focus();
                    }
                }
            }, {
                label: 'סגור',
                action: function (dialog) {
                    dialog.close();
                }
            }],
            onhide: function (dialog) {
                if (document.getElementById('dont-show-technion-scans-popup').checked) {
                    gtag('event', 'scans-dont-show');

                    try {
                        localStorage.setItem('dontShowTechnionScansPopup', Date.now().toString());
                    } catch (e) {
                        // localStorage is not available in IE/Edge when running from a local file.
                    }
                }
            }
        });

        return true;
    }

    function navbarInit() {
        $('#top-navbar-print-section-title').text(semesterFriendlyName(currentSemester));

        if (!viewingSharedSchedule) {
            var semesterSelect = $('#top-navbar-semester').find('.dropdown-menu');

            Object.keys(availableSemesters).sort().reverse().forEach(function (semester) {
                var link = $('<a class="dropdown-item"></a>')
                    .prop('href', '?semester=' + encodeURIComponent(semester))
                    .text(semesterFriendlyName(semester));
                if (semester === currentSemester) {
                    link.addClass('active');
                }
                semesterSelect.append(link);
            });

            $('#top-navbar-changes').click(function (event) {
                event.preventDefault();

                gtag('event', 'navbar-changes');

                BootstrapDialog.show({
                    title: 'שינויים במערכת השעות',
                    message: getPrettyMetadataDiff(),
                    buttons: [{
                        label: 'אשר שינויים',
                        cssClass: 'btn-primary',
                        action: function (dialog) {
                            gtag('event', metadataDiff ? 'metadata-to-current' : 'metadata-first-time');

                            setMetadataToCurrent();
                            dialog.close();
                        }
                    }, {
                        label: 'סגור',
                        action: function (dialog) {
                            dialog.close();
                        }
                    }]
                });
            });

            $('#top-navbar-login').click(function (event) {
                event.preventDefault();

                gtag('event', 'navbar-login');

                resetFirebaseAuthUI();

                if (loginDialog) {
                    loginDialog.open();
                    return;
                }

                loginDialog = BootstrapDialog.show({
                    title: 'כניסה למערכת',
                    message: $('#firebaseui-auth-container'),
                    buttons: [{
                        label: 'סגור',
                        action: function (dialog) {
                            dialog.close();
                        }
                    }],
                    autodestroy: false
                });
            });

            $('#top-navbar-personal-area').click(function (event) {
                event.preventDefault();

                gtag('event', 'navbar-personal-area');

                $(this).find('[data-toggle="tooltip"]').tooltip('hide');

                if (personalArea) {
                    personalArea.openDialog();
                }
            });

            $('#top-navbar-logout').click(function (event) {
                event.preventDefault();

                gtag('event', 'navbar-logout');

                $(this).find('[data-toggle="tooltip"]').tooltip('hide');

                BootstrapDialog.show({
                    title: 'יציאה מהמערכת',
                    message: 'האם אתם בטוחים שברצונכם לצאת מהמערכת?',
                    buttons: [{
                        label: 'יציאה',
                        cssClass: 'btn-primary',
                        action: function (dialog) {
                            firebase.auth().signOut();
                            dialog.close();
                        }
                    }, {
                        label: 'ביטול',
                        action: function (dialog) {
                            dialog.close();
                        }
                    }]
                });
            });

            $('#top-navbar-share').click(function (event) {
                event.preventDefault();
                if ($(this).find('a').hasClass('disabled')) {
                    return;
                }

                gtag('event', 'navbar-share');

                var url = location.protocol + '//' + location.host + location.pathname +
                    '?semester=' + encodeURIComponent(currentSemester) +
                    '&uid=' + encodeURIComponent(firebase.auth().currentUser.uid);
                var urlElement = $('<a target="_blank" rel="noopener">לחצו כאן לפתיחה</a>').prop('href', url);
                var shareDialogContent = $('<div>הקישור לשיתוף המערכת: </div>').append(urlElement).append('.');

                BootstrapDialog.show({
                    title: 'שיתוף מערכת',
                    message: shareDialogContent,
                    buttons: [{
                        label: 'העתק קישור',
                        cssClass: 'btn-primary',
                        action: function (dialog) {
                            copyToClipboard(url, function () {
                                dialog.close();
                            }, function () {
                                alert('ההעתקה נכשלה');
                            });
                        }
                    }, {
                        label: 'סגור',
                        action: function (dialog) {
                            dialog.close();
                        }
                    }]
                });
            });

            $('#top-navbar-undo').click(function (event) {
                event.preventDefault();

                gtag('event', 'navbar-undo');

                makeUndo();
            });

            $('#top-navbar-redo').click(function (event) {
                event.preventDefault();

                gtag('event', 'navbar-redo');

                makeRedo();
            });
        }

        $('#top-navbar-export').click(function (event) {
            event.preventDefault();

            gtag('event', 'navbar-export');

            $(this).find('[data-toggle="tooltip"]').tooltip('hide');

            var extraCalendarHeaders = [
                'NAME:' + semesterFriendlyName(currentSemester),

                // Suggested minimum interval for polling for changes.
                'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
                'X-PUBLISHED-TTL:PT1H',

                // Timezone data.
                'BEGIN:VTIMEZONE',
                'TZID:Asia/Jerusalem',
                'X-LIC-LOCATION:Asia/Jerusalem',
                'BEGIN:DAYLIGHT',
                'TZNAME:IDT',
                'TZOFFSETFROM:+0200',
                'TZOFFSETTO:+0300',
                'DTSTART:19700327T020000',
                'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1FR',
                'END:DAYLIGHT',
                'BEGIN:STANDARD',
                'TZNAME:IST',
                'TZOFFSETFROM:+0300',
                'TZOFFSETTO:+0200',
                'DTSTART:19701025T020000',
                'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
                'END:STANDARD',
                'END:VTIMEZONE'
            ];

            // Generate a unique UID every time to avoid overriding old events.
            // https://github.com/michael-maltsev/cheese-fork/issues/19
            var icsCal = ics('cheesemate.cf-' + Date.now(), 'CheeseMate', extraCalendarHeaders, 'Asia/Jerusalem');

            // Schedule.
            var dateFrom = availableSemesters[currentSemester].start;
            var dateTo = availableSemesters[currentSemester].end;

            // This is a workaround for a crazy Outlook bug. Recurring events
            // that start from 26 or 27 of March 2023 are shifted by several
            // hours.
            if (dateFrom === '2023-03-21') {
                dateFrom = '2023-03-19';
            }

            var calendarEventsUrl = 'https://michael-maltsev.github.io/technion-calendar-events/' + currentSemester + '.json';

            function doExport(daysOff) {
                courseCalendar.saveAsIcs(icsCal, dateFrom, dateTo, daysOff);

                // Exams.
                courseButtonList.getCourseNumbers(true).forEach(function (course) {
                    var general = courseManager.getGeneralInfo(course);
                    ['מועד א', 'מועד ב'].forEach(function (moed) {
                        if (general[moed]) {
                            var parsedDate = courseManager.parseExamDateTime(general[moed]);
                            if (parsedDate) {
                                var title = moed + '\' - ' + general['שם מקצוע'];
                                icsCal.addEvent(title, '', '', parsedDate.start, parsedDate.end);
                            }
                        }
                    });
                });

                var errorEmptySchedule = function () {
                    BootstrapDialog.show({
                        title: 'אופס',
                        message: 'המערכת ריקה',
                        size: BootstrapDialog.SIZE_SMALL
                    });
                };

                if (viewingSharedSchedule || typeof firebase === 'undefined' || firebase.auth().currentUser === null) {
                    if (!icsCal.download(semesterFriendlyNameForFileName(currentSemester))) {
                        errorEmptySchedule();
                    }

                    return;
                }

                var calendar = icsCal.build();
                if (!calendar) {
                    errorEmptySchedule();
                    return;
                }

                var calFilePath = firebase.auth().currentUser.uid + '/' + semesterFriendlyNameForFileName(currentSemester) + '.ics';
                var calendarUrl = 'https://files.cheesefork.cf/' + calFilePath;

                var exportCalendarDialog = BootstrapDialog.show({
                    title: ' ייצוא לקובץ iCalendar',
                    message: 'קובץ ה-iCalendar נשמר בשרת של CheeseMate ומסתנכרן אוטומטית עם המערכת שבניתם בכל פתיחה של חלון זה. ' +
                        'הקישור קבוע פר משתמש וסמסטר, כך שניתן לייבא את הקישור עצמו לכלי שתומך בכך. ' +
                        'עבור כל עדכון נוסף מספיק לפתוח את החלון פעם נוספת, במקום הורדה וייבוא בכל פעם של הקובץ. ' +
                        'שימו לב שהעדכון לא מיידי, ברוב שירותי לוח השנה הסנכרון מתבצע אחת למספר שעות.<br>' +
                        '<br>' +
                        'הקישור לקובץ iCalendar: <span class="calendar-link-placeholder">מעדכן את הקובץ בשרת...</span>.',
                    onshow: function (dialog) {
                        dialog.getButton('copy-link').disable();
                    },
                    buttons: [{
                        id: 'copy-link',
                        label: 'העתק קישור',
                        cssClass: 'btn-primary',
                        action: function (dialog) {
                            copyToClipboard(calendarUrl, function () {
                                dialog.close();
                            }, function () {
                                alert('ההעתקה נכשלה');
                            });
                        }
                    }, {
                        label: 'סגור',
                        action: function (dialog) {
                            dialog.close();
                        }
                    }]
                });

                var storageRef = firebaseStorage.ref();
                var calFileRef = storageRef.child(calFilePath);

                calFileRef.putString(calendar, 'raw', {
                    // Ask browsers not to cache the request.
                    // https://stackoverflow.com/q/42788488
                    // https://stackoverflow.com/q/41938969
                    cacheControl: 'public, max-age=0'
                }).then(function (snapshot) {
                    var urlElement = $('<a target="_blank" rel="noopener">לחצו כאן להורדה</a>').prop('href', calendarUrl);
                    exportCalendarDialog.getModalBody().find('.calendar-link-placeholder').html(urlElement);

                    exportCalendarDialog.getButton('copy-link').enable();
                }, function (error) {
                    alert('Error saving calendar to server: ' + error.message);
                });
            }

            $.getJSON(calendarEventsUrl)
                .done(function (data) {
                    doExport(data.daysOff || []);
                })
                .fail(function (jqXHR) {
                    if (jqXHR.status === 404) {
                        doExport([]);
                    } else {
                        BootstrapDialog.show({
                            title: 'שגיאה',
                            message: 'לא ניתן לטעון את נתוני ימי החופשה עבור הסמסטר הנוכחי.',
                            size: BootstrapDialog.SIZE_SMALL
                        });
                    }
                });
        });

        $('#top-navbar-home').click(function (event) {
            if (viewingFriendUid) {
                event.preventDefault();
                returnToOwnSchedule();
            }
        });

        $('#friend-schedule-banner-return-btn').click(function (event) {
            event.preventDefault();
            returnToOwnSchedule();
        });

        $('.navbar-brand').click(function (event) {
            if (viewingFriendUid) {
                event.preventDefault();
                returnToOwnSchedule();
            }
        });

        window.addEventListener('popstate', function (event) {
            if (event.state && event.state.viewingFriend) {
                watchFriendSchedule(event.state.viewingFriend, event.state.friendName, true);
            } else if (viewingFriendUid) {
                returnToOwnSchedule(true);
            }
        });
    }

    function firebaseInit() {
        var isHostingDomain = (typeof window !== 'undefined' && window.location &&
            (window.location.hostname === 'cheesemate-yk.web.app' || window.location.hostname === 'cheesemate-yk.firebaseapp.com'));
        var config = {
            apiKey: 'AIzaSyC7leQH8fYdT_ycbYsezVXSSYgtK1wBOEU',
            authDomain: isHostingDomain ? window.location.hostname : 'cheesemate-yk.firebaseapp.com',
            appId: '1:215004619874:web:2049a06ba5c2aa95fd1d3b',
            projectId: 'cheesemate-yk',
            storageBucket: 'cheesemate-yk.firebasestorage.app',
            messagingSenderId: '215004619874'
        };
        firebase.initializeApp(config);

        firestoreDb = firebase.firestore();
        if (courseCalendar) {
            courseCalendar.firestoreDb = firestoreDb;
        }

        firebaseStorage = firebase.app().storage();

        personalArea = new PersonalArea({
            firestoreDb: firestoreDb,
            onBeforeAccountDelete: function () {
                if (typeof stopScheduleWatching === 'function') {
                    stopScheduleWatching();
                    stopScheduleWatching = null;
                }
                if (stopCourseStudentCountsWatching) {
                    stopCourseStudentCountsWatching();
                }
                if (notificationsManager) {
                    notificationsManager.stopWatching();
                }
            },
            onUsernameChanged: function (username) {
                var tooltipText = 'מחובר בתור: ' + firestoreDisplayNameDecode(username);
                $('#top-navbar-personal-area').find('a').attr('data-original-title', tooltipText);
                $('#top-navbar-logout').find('a').attr('data-original-title', tooltipText);
                var semDoc = firestoreAuthenticatedUserDoc();
                if (semDoc) {
                    semDoc.set({ displayName: username }, { merge: true });
                }
            },
            onIncomingRequestsCountChanged: function (count) {
                var badge = $('#top-navbar-personal-area .unread-count-badge');
                if ( count > 0) {
                    badge.text(count).removeClass('d-none');
                } else {
                    badge.addClass('d-none');
                }
            },
            onFriendsChanged: function () {
                recomputeCourseStudentCounts();
            },
            onLevelChanged: function (level) {
                var isAdmin = (level === 1);
                if (isAdmin) {
                    $('#top-navbar-admin').removeClass('d-none');
                } else {
                    $('#top-navbar-admin').addClass('d-none');
                }
            }
        });

        notificationsManager = new NotificationsManager({
            firestoreDb: firestoreDb,
            element: $('#top-navbar-notifications'),
            badgeElement: $('#notifications-badge'),
            listElement: $('#notifications-list-container'),
            markAllBtn: $('#notifications-mark-all-read')
        });
        window.personalArea = personalArea;
        window.notificationsManager = notificationsManager;

        watchCourseStudentCounts();
    }

    function stringHexEncode(str) {
        var result = '';
        for (var i = 0; i < str.length; i++) {
            var hex = str.charCodeAt(i).toString(16);
            result += ('000' + hex).slice(-4);
        }
        return result;
    }

    function getLessonTypeForCourse(courseNumber, lesson) {
        if (/^(394[89]\d\d|03940[89]\d\d)$/.test(courseNumber)) {
            return 'sport';
        }
        return stringHexEncode(lesson['סוג'] || '');
    }

    function timeStrToMinutes(str) {
        var parts = (str || '').split(':');
        return parseInt(parts[0], 10) * 60 + parseInt(parts[1] || '0', 10);
    }

    function getBusyIntervalsFromSession(session) {
        if (!session) {
            return null;
        }
        var semesterCoursesKey = currentSemester + '_courses';
        var semesterCustomEventsKey = currentSemester + '_custom_events';
        var courses = session[semesterCoursesKey];
        var customEvents = session[semesterCustomEventsKey] || {};
        var hasCourses = Array.isArray(courses) && courses.length > 0;
        var hasCustomEvents = customEvents && typeof customEvents === 'object' && Object.keys(customEvents).length > 0;
        if (!hasCourses && !hasCustomEvents) {
            return null;
        }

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

        var busyByDay = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

        if (hasCourses) {
            courses.forEach(function (course) {
                if (!courseManager.doesExist(course)) {
                    return;
                }
                var courseKey = currentSemester + '_' + course;
                var courseSelections = session[courseKey] || {};
                var schedule = courseManager.getSchedule(course) || [];
                var lessonsAdded = {};

                for (var i = 0; i < schedule.length; i++) {
                    var lesson = schedule[i];
                    if (lessonsAdded[lesson['מס.']] && lessonsAdded[lesson['מס.']] !== lesson['קבוצה']) {
                        continue;
                    }
                    lessonsAdded[lesson['מס.']] = lesson['קבוצה'];

                    var lessonType = getLessonTypeForCourse(course, lesson);
                    var selectedNum = courseSelections[lessonType];
                    if (selectedNum !== undefined && selectedNum !== null && selectedNum !== '-' &&
                        String(lesson['מס.']) === String(selectedNum)) {
                        var dayNum = dayMapping[lesson['יום']];
                        var parsedTime = lesson['שעה'] ? courseManager.parseLessonTime(lesson['שעה']) : null;
                        if (dayNum && parsedTime && busyByDay[dayNum]) {
                            var startMin = timeStrToMinutes(parsedTime.start);
                            var endMin = (parsedTime.end === '00:00') ? (24 * 60) : timeStrToMinutes(parsedTime.end);
                            var general = courseManager.getGeneralInfo(course);
                            var courseName = (general && general['שם מקצוע']) ? general['שם מקצוע'] : course;
                            var lessonTypeAndNum = courseManager.getLessonTypeAndNumber(lesson);
                            var eventLabel = courseName + (lessonTypeAndNum ? ' (' + lessonTypeAndNum + ')' : '');
                            busyByDay[dayNum].push({ start: startMin, end: endMin, label: eventLabel });
                        }
                    }
                }
            });
        }

        if (hasCustomEvents) {
            Object.keys(customEvents).forEach(function (eventId) {
                var ev = customEvents[eventId];
                if (ev && ev.start && ev.end) {
                    var startMatch = /^2017-01-0([1-7])T(\d\d):(\d\d)/.exec(ev.start);
                    var endMatch = /^2017-01-0([1-7])T(\d\d):(\d\d)/.exec(ev.end);
                    if (startMatch && endMatch) {
                        var startDay = parseInt(startMatch[1], 10);
                        var endDay = parseInt(endMatch[1], 10);
                        var cStartMin = parseInt(startMatch[2], 10) * 60 + parseInt(startMatch[3], 10);
                        var cEndMin = (endDay > startDay) ? (24 * 60) : (parseInt(endMatch[2], 10) * 60 + parseInt(endMatch[3], 10));
                        if (busyByDay[startDay]) {
                            var customLabel = (ev.title || 'אירוע מותאם אישית').replace(/\n/g, ', ').trim();
                            busyByDay[startDay].push({ start: cStartMin, end: cEndMin, label: customLabel });
                        }
                    }
                }
            });
        }

        return busyByDay;
    }

    function recomputeCourseStudentCounts() {
        if (!courseButtonList) {
            return;
        }

        var currentUserUid = (typeof firebase !== 'undefined' && firebase.auth().currentUser) ? firebase.auth().currentUser.uid : null;
        var excludedUid = viewingFriendUid || scheduleSharingUserId || currentUserUid;
        var semesterCoursesKey = currentSemester + '_courses';
        var studentCountsMap = {};
        var seenUserCourse = {};

        var friendsList = (personalArea && personalArea.userDocData && Array.isArray(personalArea.userDocData.friends)) ?
            personalArea.userDocData.friends : [];
        var friendsMap = {};
        friendsList.forEach(function (fUid) {
            if (fUid) {
                friendsMap[fUid] = true;
            }
        });

        var courseFriendMap = {};
        var eventFriendsMap = {};
        var myFirestoreScheduleData = null;

        if (lastSemesterDocsSnapshot) {
            lastSemesterDocsSnapshot.forEach(function (doc) {
                if (doc.id !== currentSemester) {
                    return;
                }
                var userDocRef = doc.ref.parent && doc.ref.parent.parent;
                var uid = userDocRef ? userDocRef.id : null;
                if (uid && currentUserUid && uid === currentUserUid) {
                    myFirestoreScheduleData = doc.data() || {};
                }
                if (!uid || uid === excludedUid) {
                    return;
                }
                var data = doc.data() || {};
                var courses = data[semesterCoursesKey];
                if (Array.isArray(courses)) {
                    courses.forEach(function (course) {
                        var key = uid + '_' + course;
                        if (!seenUserCourse[key]) {
                            seenUserCourse[key] = true;
                            studentCountsMap[course] = (studentCountsMap[course] || 0) + 1;
                        }
                    });
                }

                // If this user is a friend of the logged-in user
                if (friendsMap[uid]) {
                    var friendName = (personalArea && personalArea.getFriendDisplayName ? personalArea.getFriendDisplayName(uid) : null) ||
                        data.displayName ||
                        'חבר';
                    var profile = (personalArea && personalArea.getProfileInfo ? personalArea.getProfileInfo(uid) : null) || {};
                    var friendLevel = (typeof profile.level === 'number') ? profile.level : (typeof data.level === 'number' ? data.level : (data.role === 'admin' ? 1 : 0));
                    var isFriendAdmin = (typeof RoleManager !== 'undefined')
                        ? RoleManager.isAdmin(friendLevel)
                        : Boolean(profile.isAdmin || friendLevel === 1 || data.role === 'admin' || data.role === 'Administrator');

                    // 1. Record friend for all events/lessons they take in any course (for selected, unselected, and previewed options)
                    var friendCourses = data[semesterCoursesKey];
                    if (Array.isArray(friendCourses)) {
                        friendCourses.forEach(function (course) {
                            var courseKey = currentSemester + '_' + course;
                            var friendCourseSelections = $.extend(true, {}, data[courseKey] || {});

                            // Also check for flat keys with dot notation (e.g. "202601_00140003.הרצאה")
                            // in case they were written by previous versions.
                            // Nested map entries are newer and take precedence over legacy flat keys.
                            var prefix = courseKey + '.';
                            Object.keys(data).forEach(function (key) {
                                if (key.indexOf(prefix) === 0) {
                                    var lessonType = key.slice(prefix.length);
                                    if (friendCourseSelections[lessonType] === undefined &&
                                        data[key] !== undefined && data[key] !== null && typeof data[key] !== 'object') {
                                        friendCourseSelections[lessonType] = data[key];
                                    }
                                }
                            });

                            if (friendCourseSelections && typeof friendCourseSelections === 'object') {
                                Object.keys(friendCourseSelections).forEach(function (lessonType) {
                                    var friendLessonNum = friendCourseSelections[lessonType];
                                    if (friendLessonNum !== undefined && friendLessonNum !== null && friendLessonNum !== '-') {
                                        var eventKey = course + '.' + lessonType + '.' + friendLessonNum;
                                        if (!eventFriendsMap[eventKey]) {
                                            eventFriendsMap[eventKey] = { count: 0, names: [], friends: [] };
                                        }
                                        eventFriendsMap[eventKey].count++;
                                        eventFriendsMap[eventKey].names.push(friendName);
                                        eventFriendsMap[eventKey].friends.push({
                                            uid: uid,
                                            username: friendName,
                                            email: profile.email || '',
                                            level: friendLevel,
                                            role: profile.role || data.role,
                                            isAdmin: isFriendAdmin
                                        });
                                    }
                                });
                            }
                        });
                    }

                    // 2. Track friends attending each course (for course button badge)
                    if (Array.isArray(friendCourses)) {
                        friendCourses.forEach(function (course) {
                            if (!courseFriendMap[course]) {
                                courseFriendMap[course] = {};
                            }

                            courseFriendMap[course][uid] = {
                                uid: uid,
                                username: friendName,
                                email: profile.email || '',
                                level: friendLevel,
                                role: profile.role || data.role,
                                isAdmin: isFriendAdmin
                            };
                        });
                    }

                    // 3. Track friends sharing each available 1-hour slot (Sunday-Thursday, 08:30-18:30)
                    var friendSession = savedSessionFromFirestoreData(data);
                    var friendBusyByDay = getBusyIntervalsFromSession(friendSession);
                    if (friendBusyByDay) {
                        for (var dayNum = 1; dayNum <= 5; dayNum++) {
                            var dayBusy = friendBusyByDay[dayNum] || [];
                            for (var hour = 8; hour < 18; hour++) {
                                var slotStartMin = hour * 60 + 30;
                                var slotEndMin = (hour + 1) * 60 + 30;
                                var startStr = ('0' + hour).slice(-2) + ':30';
                                var endStr = ('0' + (hour + 1)).slice(-2) + ':30';
                                var slotKey = 'available_slot.' + dayNum + '.' + startStr + '-' + endStr;
                                if (!eventFriendsMap[slotKey]) {
                                    eventFriendsMap[slotKey] = { count: 0, names: [], friends: [], busyFriends: [] };
                                }
                                var matchingBusy = dayBusy.filter(function (interval) {
                                    return interval.start < slotEndMin && interval.end > slotStartMin;
                                });
                                if (matchingBusy.length === 0) {
                                    eventFriendsMap[slotKey].count++;
                                    eventFriendsMap[slotKey].names.push(friendName);
                                    eventFriendsMap[slotKey].friends.push({
                                        uid: uid,
                                        username: friendName,
                                        email: profile.email || '',
                                        level: friendLevel,
                                        role: profile.role || data.role,
                                        isAdmin: isFriendAdmin
                                    });
                                } else {
                                    var attendingEvents = [];
                                    matchingBusy.forEach(function (interval) {
                                        if (interval.label && attendingEvents.indexOf(interval.label) === -1) {
                                            attendingEvents.push(interval.label);
                                        }
                                    });
                                    eventFriendsMap[slotKey].busyFriends.push({
                                        uid: uid,
                                        username: friendName,
                                        email: profile.email || '',
                                        level: friendLevel,
                                        role: profile.role || data.role,
                                        isAdmin: isFriendAdmin,
                                        attendingEvents: attendingEvents
                                    });
                                }
                            }
                        }
                    }
                }
            });
        }

        if (viewingFriendUid || viewingSharedSchedule) {
            var myScheduleData = myFirestoreScheduleData ? savedSessionFromFirestoreData(myFirestoreScheduleData) : (ownSavedSession || (!currentUserUid ? savedSessionFromLocalStorage() : null));
            if (myScheduleData) {
                var myCourses = myScheduleData[semesterCoursesKey];
                if (Array.isArray(myCourses)) {
                    myCourses.forEach(function (course) {
                        var courseKey = currentSemester + '_' + course;
                        var myCourseSelections = myScheduleData[courseKey];
                        if (myCourseSelections && typeof myCourseSelections === 'object') {
                            Object.keys(myCourseSelections).forEach(function (lessonType) {
                                var myLessonNum = myCourseSelections[lessonType];
                                if (myLessonNum !== undefined && myLessonNum !== null && myLessonNum !== '-') {
                                    var eventKey = course + '.' + lessonType + '.' + myLessonNum;
                                    if (!eventFriendsMap[eventKey]) {
                                        eventFriendsMap[eventKey] = { count: 0, names: [], friends: [] };
                                    }
                                    eventFriendsMap[eventKey].sharedWithMe = true;
                                }
                            });
                        }
                    });
                }

                var myBusyByDay = getBusyIntervalsFromSession(myScheduleData);
                if (myBusyByDay) {
                    for (var myDayNum = 1; myDayNum <= 5; myDayNum++) {
                        var myDayBusy = myBusyByDay[myDayNum] || [];
                        for (var myHour = 8; myHour < 18; myHour++) {
                            var mySlotStartMin = myHour * 60 + 30;
                            var mySlotEndMin = (myHour + 1) * 60 + 30;
                            var amIBusyInSlot = myDayBusy.some(function (interval) {
                                return interval.start < mySlotEndMin && interval.end > mySlotStartMin;
                            });
                            if (!amIBusyInSlot) {
                                var myStartStr = ('0' + myHour).slice(-2) + ':30';
                                var myEndStr = ('0' + (myHour + 1)).slice(-2) + ':30';
                                var mySlotKey = 'available_slot.' + myDayNum + '.' + myStartStr + '-' + myEndStr;
                                if (!eventFriendsMap[mySlotKey]) {
                                    eventFriendsMap[mySlotKey] = { count: 0, names: [], friends: [], busyFriends: [] };
                                }
                                eventFriendsMap[mySlotKey].sharedWithMe = true;
                            }
                        }
                    }
                }
            }
        }

        var courseFriendCounts = {};
        Object.keys(courseFriendMap).forEach(function (course) {
            var friendObj = courseFriendMap[course];
            var uids = Object.keys(friendObj);
            var names = [];
            var friendsList = [];
            uids.forEach(function (fUid) {
                names.push(friendObj[fUid].username);
                friendsList.push(friendObj[fUid]);
            });
            courseFriendCounts[course] = {
                count: uids.length,
                names: names,
                friends: friendsList
            };
        });

        courseButtonList.setCourseStudentCounts(studentCountsMap);
        courseButtonList.setCourseFriendCounts(courseFriendCounts);
        if (courseCalendar && courseCalendar.setEventFriendCounts) {
            courseCalendar.setEventFriendCounts(eventFriendsMap);
        }
    }

    function watchCourseStudentCounts() {
        if (!firestoreDb) {
            return;
        }
        if (stopCourseStudentCountsWatching) {
            stopCourseStudentCountsWatching();
        }
        stopCourseStudentCountsWatching = firestoreDb.collectionGroup('semesters').onSnapshot(function (snapshot) {
            lastSemesterDocsSnapshot = snapshot;
            recomputeCourseStudentCounts();
        }, function () {});
    }

    function resetFirebaseAuthUI() {
        if (firebaseUI && firebaseUIConfig) {
            firebaseUI.start('#firebaseui-auth-container', firebaseUIConfig);
        }
    }

    function firebaseAuthUIInit(onInitialized) {
        // FirebaseUI config.
        firebaseUIConfig = {
            // Opens IDP Providers sign-in flow in a popup.
            signInFlow: 'popup',
            signInOptions: [
                firebase.auth.GoogleAuthProvider.PROVIDER_ID,
                firebase.auth.EmailAuthProvider.PROVIDER_ID
                // I wanted to implement viewing Facebook friends' schedule via the Facebook API,
                // but they require business verification for the user_friends permission. -_-
                // https://stackoverflow.com/questions/51089608/business-verification-required-as-part-of-my-app-review
                /*,
                {
                    provider: firebase.auth.FacebookAuthProvider.PROVIDER_ID,
                    scopes: [
                        'public_profile',
                        'email',
                        'user_friends'
                    ]
                }*/
            ],
            callbacks: {
                // Called when the user has been successfully signed in.
                signInSuccessWithAuthResult: function (authResult) {
                    if (authResult.user && loginDialog) {
                        try {
                            loginDialog.close();
                        } catch (e) {}
                    }
                    // Do not redirect.
                    return false;
                }
            },
            signInSuccessUrl: window.location.href,
            // Terms of service url.
            //tosUrl: 'https://policies.google.com/terms',
            // Privacy policy url.
            //privacyPolicyUrl: 'https://policies.google.com/privacy',
            // Disable accountchooser.com which is enabled by default.
            credentialHelper: firebaseui.auth.CredentialHelper.NONE
        };

        // Initialize the FirebaseUI Widget using Firebase.
        firebaseUI = new firebaseui.auth.AuthUI(firebase.auth());

        var authInitialized = false;

        // Listen to change in auth state so it displays the correct UI for when
        // the user is signed in or not.
        firebase.auth().onAuthStateChanged(function (user) {
            user ? handleSignedInUser(user) : handleSignedOutUser();
            if (!authInitialized) {
                onInitialized();
                authInitialized = true;
            } else if (user) {
                // Slow reload.
                $('#page-loader').show();
                if (typeof stopScheduleWatching === 'function') {
                    stopScheduleWatching();
                    stopScheduleWatching = null;
                }
                resetSchedule();
                watchSavedSchedule(function () {
                    $('#page-loader').hide();
                });
            } else {
                // Fast reload.
                if (typeof stopScheduleWatching === 'function') {
                    stopScheduleWatching();
                    stopScheduleWatching = null;
                }
                resetSchedule();
                watchSavedSchedule(function () {});
            }
        });

        function handleSignedInUser(user) {
            var defaultName = (user.email ? user.email.split('@')[0] : null) || user.displayName || user.email || 'משתמש לא מזוהה';
            var tooltipText = 'מחובר בתור: ' + firestoreDisplayNameDecode(defaultName);
            $('#top-navbar-login').addClass('d-none');
            $('#top-navbar-personal-area').removeClass('d-none')
                .find('a').attr('data-original-title', tooltipText);
            $('#top-navbar-logout').removeClass('d-none')
                .find('a').attr('data-original-title', tooltipText);
            $('#top-navbar-share').find('a').removeClass('disabled').tooltip('disable');
            if (personalArea) {
                personalArea.onUserSignedIn(user);
            }
            if (notificationsManager) {
                notificationsManager.onUserSignedIn(user);
            }
            if (personalArea && window.location.search && window.location.search.indexOf('tab=friends') !== -1) {
                setTimeout(function () {
                    personalArea.openDialog();
                }, 300);
                if (window.history && window.history.replaceState) {
                    var cleanSearch = window.location.search.replace(/([?&])tab=friends(&|$)/, function (match, p1, p2) {
                        return p2 === '&' ? p1 : '';
                    });
                    var cleanUrl = window.location.pathname + (cleanSearch && cleanSearch !== '?' ? cleanSearch : '');
                    window.history.replaceState(null, '', cleanUrl || '/');
                }
            }
            recomputeCourseStudentCounts();
        }

        function handleSignedOutUser() {
            if (personalArea) {
                personalArea.stopWatching();
            }
            if (notificationsManager) {
                notificationsManager.onUserSignedOut();
            }
            recomputeCourseStudentCounts();
            $('#top-navbar-personal-area').addClass('d-none');
            $('#top-navbar-admin').addClass('d-none');
            $('#top-navbar-logout').addClass('d-none');
            $('#top-navbar-login').removeClass('d-none');
            $('#top-navbar-share').find('a').addClass('disabled').tooltip('enable');
            firebaseUI.start('#firebaseui-auth-container', firebaseUIConfig);
        }
    }

    function semesterFriendlyName(semester) {
        var year = parseInt(semester.slice(0, 4), 10);
        var semesterCode = semester.slice(4);

        switch (semesterCode) {
        case '01':
            return 'חורף ' + year + '-' + (year + 1);

        case '02':
            return 'אביב ' + (year + 1);

        case '03':
            return 'קיץ ' + (year + 1);

        default:
            return semester;
        }
    }

    function semesterFriendlyNameForFileName(semester) {
        var year = parseInt(semester.slice(0, 4), 10);
        var semesterCode = semester.slice(4);

        switch (semesterCode) {
        case '01':
            return 'winter-' + year + '-' + (year + 1);

        case '02':
            return 'spring-' + (year + 1);

        case '03':
            return 'summer-' + (year + 1);

        default:
            return semester;
        }
    }

    function updateGeneralInfoLine() {
        var courses = 0;
        var points = 0;

        courseButtonList.getCourseNumbers(true).forEach(function (course) {
            var general = courseManager.getGeneralInfo(course);
            courses++;
            points += parseFloat(general['נקודות']);
        });

        points = points.toFixed(1).replace(/\.0+$/, '');

        var text;
        if (courses > 0) {
            if (courses === 1) {
                text = 'מקצוע אחד';
            } else {
                text = courses + ' מקצועות';
            }

            text += ', ';
            if (points === '1') {
                text += 'נקודה אחת';
            } else {
                text += points + ' נקודות';
            }
        } else {
            text = 'לא נבחרו מקצועות';
        }

        $('#general-info').text(text);
    }

    function selectedCourseSave(course) {
        var metadataCourseKey = null;
        var courseData = null;
        var metadataUpdate = !!metadataDiff;
        if (metadataUpdate) {
            metadataCourseKey = currentSemester + '_metadata_' + course;
            courseData = courseManager.getCourseData(course);
        }

        var semesterCoursesKey = currentSemester + '_courses';
        var courseKey = currentSemester + '_' + course;

        currentSavedSession = currentSavedSession || {};
        currentSavedSession[semesterCoursesKey] = currentSavedSession[semesterCoursesKey] || [];

        // Keep all of the items from currentSavedSession[semesterCoursesKey], even if there
        // are numbers of courses which don't exist anymore. Use the button list for the order.
        var courseNumbers = courseButtonList.getCourseNumbers(true);
        currentSavedSession[semesterCoursesKey] = courseNumbers.concat(
            $(currentSavedSession[semesterCoursesKey]).not(courseNumbers).get());
        currentSavedSession[courseKey] = currentSavedSession[courseKey] || {};

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var input = {};
            input[semesterCoursesKey] = currentSavedSession[semesterCoursesKey];
            input[courseKey] = currentSavedSession[courseKey];
            if (metadataUpdate) {
                input[metadataCourseKey] = courseData;
            }
            doc.set(input, { merge: true }).catch(function (err) {
                console.warn('Firestore selectedCourseSave failed:', err);
            });
        }
        try {
            localStorage.setItem(semesterCoursesKey, JSON.stringify(currentSavedSession[semesterCoursesKey]));
            localStorage.setItem(courseKey, JSON.stringify(currentSavedSession[courseKey]));
            if (metadataUpdate) {
                localStorage.setItem(metadataCourseKey, JSON.stringify(courseData));
            }
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        onSavedSessionChange();
    }

    function coursesOrderSave() {
        // Save only the course order when reordering via drag-and-drop
        var semesterCoursesKey = currentSemester + '_courses';
        var courseNumbers = courseButtonList.getCourseNumbers(true);
        currentSavedSession = currentSavedSession || {};
        currentSavedSession[semesterCoursesKey] = currentSavedSession[semesterCoursesKey] || [];
        currentSavedSession[semesterCoursesKey] = courseNumbers.concat(
            $(currentSavedSession[semesterCoursesKey]).not(courseNumbers).get());

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var input = {};
            input[semesterCoursesKey] = currentSavedSession[semesterCoursesKey];
            doc.set(input, { merge: true }).catch(function (err) {
                console.warn('Firestore coursesOrderSave failed:', err);
            });
        }
        try {
            localStorage.setItem(semesterCoursesKey, JSON.stringify(currentSavedSession[semesterCoursesKey]));
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        onSavedSessionChange();
    }

    function selectedCourseUnsave(course) {
        var metadataCourseKey = currentSemester + '_metadata_' + course;

        var semesterCoursesKey = currentSemester + '_courses';
        var courseKey = currentSemester + '_' + course;

        currentSavedSession = currentSavedSession || {};
        var oldCourseSelections = currentSavedSession[courseKey] || {};
        currentSavedSession[semesterCoursesKey] = (currentSavedSession[semesterCoursesKey] || []).filter(function (item) {
            return item !== course;
        });
        delete currentSavedSession[courseKey];

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var input = {};
            input[semesterCoursesKey] = firebase.firestore.FieldValue.arrayRemove(course);
            input[courseKey] = firebase.firestore.FieldValue.delete();
            input[metadataCourseKey] = firebase.firestore.FieldValue.delete();
            Object.keys(oldCourseSelections).forEach(function (lessonType) {
                input[courseKey + '.' + lessonType] = firebase.firestore.FieldValue.delete();
            });
            doc.set(input, { merge: true }).catch(function (err) {
                console.warn('Firestore selectedCourseUnsave failed:', err);
            });
        }
        try {
            localStorage.setItem(semesterCoursesKey, JSON.stringify(currentSavedSession[semesterCoursesKey]));
            localStorage.removeItem(courseKey);
            localStorage.removeItem(metadataCourseKey);
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        onSavedSessionChange();

        if (metadataDiff && metadataDiff[course]) {
            delete metadataDiff[course];
            onMetadataDiffChange();
        }
    }

    function selectedLessonSave(course, lessonNumber, lessonType) {
        var courseKey = currentSemester + '_' + course;

        currentSavedSession = currentSavedSession || {};
        currentSavedSession[courseKey] = currentSavedSession[courseKey] || {};
        currentSavedSession[courseKey][lessonType] = lessonNumber;

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var input = {};
            input[courseKey] = currentSavedSession[courseKey];
            input[courseKey + '.' + lessonType] = firebase.firestore.FieldValue.delete();
            doc.set(input, { merge: true }).catch(function (err) {
                console.warn('Firestore selectedLessonSave failed:', err);
            });
        }
        try {
            localStorage.setItem(courseKey, JSON.stringify(currentSavedSession[courseKey]));
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        onSavedSessionChange();
    }

    function selectedLessonUnsave(course, lessonNumber, lessonType) {
        var courseKey = currentSemester + '_' + course;

        currentSavedSession = currentSavedSession || {};
        currentSavedSession[courseKey] = currentSavedSession[courseKey] || {};
        delete currentSavedSession[courseKey][lessonType];

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var setInput = {};
            setInput[courseKey] = $.extend({}, currentSavedSession[courseKey]);
            setInput[courseKey][lessonType] = firebase.firestore.FieldValue.delete();
            setInput[courseKey + '.' + lessonType] = firebase.firestore.FieldValue.delete();
            doc.set(setInput, { merge: true }).catch(function (err) {
                console.warn('Firestore selectedLessonUnsave failed:', err);
            });
        }
        try {
            localStorage.setItem(courseKey, JSON.stringify(currentSavedSession[courseKey]));
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        onSavedSessionChange();
    }

    function customEventSave(eventId, eventData) {
        var semesterCustomEventsKey = currentSemester + '_custom_events';

        currentSavedSession = currentSavedSession || {};
        currentSavedSession[semesterCustomEventsKey] = currentSavedSession[semesterCustomEventsKey] || {};
        currentSavedSession[semesterCustomEventsKey][eventId] = eventData;

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var input = {};
            input[semesterCustomEventsKey] = currentSavedSession[semesterCustomEventsKey];
            input[semesterCustomEventsKey + '.' + eventId] = firebase.firestore.FieldValue.delete();
            doc.set(input, { merge: true }).catch(function (err) {
                console.warn('Firestore customEventSave failed:', err);
            });
        }
        try {
            localStorage.setItem(semesterCustomEventsKey, JSON.stringify(currentSavedSession[semesterCustomEventsKey]));
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        onSavedSessionChange();
    }

    function customEventUnsave(eventId) {
        var semesterCustomEventsKey = currentSemester + '_custom_events';

        currentSavedSession = currentSavedSession || {};
        currentSavedSession[semesterCustomEventsKey] = currentSavedSession[semesterCustomEventsKey] || {};
        delete currentSavedSession[semesterCustomEventsKey][eventId];

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var setInput = {};
            setInput[semesterCustomEventsKey] = $.extend({}, currentSavedSession[semesterCustomEventsKey]);
            setInput[semesterCustomEventsKey][eventId] = firebase.firestore.FieldValue.delete();
            setInput[semesterCustomEventsKey + '.' + eventId] = firebase.firestore.FieldValue.delete();
            doc.set(setInput, { merge: true }).catch(function (err) {
                console.warn('Firestore customEventUnsave failed:', err);
            });
        }
        try {
            localStorage.setItem(semesterCustomEventsKey, JSON.stringify(currentSavedSession[semesterCustomEventsKey]));
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        onSavedSessionChange();
    }

    function watchSharedSchedule(onLoadedFunc) {
        var firstDataLoaded = false;

        var doc = firestoreUserDoc(scheduleSharingUserId);
        stopScheduleWatching = doc.onSnapshot(function (result) {
            var session = result.exists ? savedSessionFromFirestoreData(result.data()) : {};
            setScheduleFromSavedSession(session, !firstDataLoaded);

            if (result.exists && result.data().displayName) {
                var displayName = firestoreDisplayNameDecode(result.data().displayName);
                var sharingNameEl = $('#sharing-user-name');
                sharingNameEl.text(displayName);
                if (firestoreDb && scheduleSharingUserId) {
                    firestoreDb.collection('users').doc(scheduleSharingUserId).get().then(function (uDoc) {
                        if (uDoc.exists) {
                            var uData = uDoc.data() || {};
                            if (typeof RoleManager !== 'undefined') {
                                RoleManager.applyRoleHover(sharingNameEl, uData);
                            } else if (uData.level === 1 || uData.role === 'admin' || uData.role === 'Administrator') {
                                sharingNameEl.addClass('admin-golden-gradient');
                            } else if (uData.level === 2) {
                                sharingNameEl.addClass('role-atmosphere-gradient');
                            } else {
                                sharingNameEl.removeClass('admin-golden-gradient role-atmosphere-gradient');
                            }
                        }
                    }).catch(function () {});
                }
                $('#sharing-user-known').removeClass('d-none');
                $('#sharing-user-unknown').addClass('d-none');
                document.title = displayName + ' - CheeseMate - CheeseFork With Friends';
            } else {
                if (typeof RoleManager !== 'undefined') {
                    RoleManager.applyRoleHover($('#sharing-user-name'), 0);
                } else {
                    $('#sharing-user-name').removeClass('admin-golden-gradient');
                }
                $('#sharing-user-unknown').removeClass('d-none');
                $('#sharing-user-known').addClass('d-none');
                document.title = 'CheeseMate - CheeseFork With Friends';
            }

            if (!firstDataLoaded) {
                onLoadedFunc();
                firstDataLoaded = true;
            }
        }, function (error) {
            alert('Error loading data from server: ' + error);
        });
    }

    function watchFriendSchedule(friendUid, friendName, isPopState) {
        if (!friendUid) {
            return;
        }

        if (typeof stopScheduleWatching === 'function') {
            stopScheduleWatching();
            stopScheduleWatching = null;
        }

        if (!viewingFriendUid && !viewingSharedSchedule && currentSavedSession) {
            ownSavedSession = $.extend(true, {}, currentSavedSession);
        }

        viewingFriendUid = friendUid;
        viewingFriendName = friendName || 'חבר';

        // Set UI to readonly
        courseButtonList.setReadonly(true);
        courseCalendar.setReadonly(true);

        // Hide edit-only controls
        $('#course-select').closest('[data-intro]').hide();
        $('#top-navbar-undo, #top-navbar-redo').addClass('d-none');
        $('#top-navbar-home').removeClass('d-none');

        // Show friend schedule banner
        var bannerName = $('#friend-schedule-banner-name');
        bannerName.text(viewingFriendName);
        var friendProfile = (personalArea && personalArea.getProfileInfo ? personalArea.getProfileInfo(friendUid) : null) || {};
        if (typeof RoleManager !== 'undefined') {
            RoleManager.applyRoleHover(bannerName, friendProfile);
        } else if (friendProfile.isAdmin || friendProfile.level === 1) {
            bannerName.addClass('admin-golden-gradient');
        } else if (friendProfile.level === 2) {
            bannerName.addClass('role-atmosphere-gradient');
        } else {
            bannerName.removeClass('admin-golden-gradient role-atmosphere-gradient');
        }
        $('#friend-schedule-banner').css('display', 'flex');

        document.title = viewingFriendName + ' - מערכת שעות - CheeseMate';

        if (!isPopState) {
            try {
                history.pushState({ viewingFriend: friendUid, friendName: viewingFriendName }, '', window.location.pathname + window.location.search);
            } catch (e) {
                // Ignore history errors if any
            }
        }

        $('#page-loader').show();

        var firstDataLoaded = false;
        var doc = firestoreUserDoc(friendUid);
        stopScheduleWatching = doc.onSnapshot(function (result) {
            var session = result.exists ? savedSessionFromFirestoreData(result.data()) : {};
            setScheduleFromSavedSession(session, !firstDataLoaded);

            if (!firstDataLoaded) {
                $('#page-loader').hide();
                firstDataLoaded = true;
            }
        }, function (error) {
            $('#page-loader').hide();
            BootstrapDialog.show({
                title: 'שגיאה',
                message: 'לא ניתן לטעון את המערכת של ' + viewingFriendName + '. ייתכן שהחבר טרם בנה מערכת לסמסטר זה.',
                type: BootstrapDialog.TYPE_DANGER
            });
        });
    }

    function returnToOwnSchedule(isPopState) {
        if (!viewingFriendUid) {
            return;
        }

        if (typeof stopScheduleWatching === 'function') {
            stopScheduleWatching();
            stopScheduleWatching = null;
        }

        viewingFriendUid = null;
        viewingFriendName = null;

        // Hide friend schedule banner
        if (typeof RoleManager !== 'undefined') {
            RoleManager.applyRoleHover($('#friend-schedule-banner-name'), 0);
        } else {
            $('#friend-schedule-banner-name').removeClass('admin-golden-gradient');
        }
        $('#friend-schedule-banner').hide();

        if (!viewingSharedSchedule) {
            $('#top-navbar-home').addClass('d-none');
        }

        // Show edit controls
        $('#course-select').closest('[data-intro]').show();
        courseButtonList.setReadonly(false);
        courseCalendar.setReadonly(false);

        document.title = 'CheeseMate - CheeseFork With Friends';

        if (!isPopState) {
            try {
                history.pushState(null, '', window.location.pathname + window.location.search);
            } catch (e) {
                // Ignore history errors
            }
        }

        $('#page-loader').show();
        resetSchedule();
        watchSavedSchedule(function () {
            $('#page-loader').hide();
        });
    }

    window.cheeseMateViewFriendSchedule = function (friendUid, friendName) {
        watchFriendSchedule(friendUid, friendName);
    };

    function watchSavedSchedule(onLoadedFunc) {
        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var firstDataLoaded = false;
            var loadSafetyTimer = setTimeout(function () {
                if (!firstDataLoaded) {
                    firstDataLoaded = true;
                    if (!currentSavedSession || Object.keys(currentSavedSession).length === 0) {
                        currentSavedSession = savedSessionFromLocalStorage() || {};
                        setScheduleFromSavedSession(currentSavedSession, false);
                    }
                    onSavedSessionReset();
                    if (typeof onLoadedFunc === 'function') {
                        onLoadedFunc();
                    }
                }
            }, 7000);

            var unsub = doc.onSnapshot(function (result) {
                if (result.metadata.hasPendingWrites) {
                    // The callback was called as a result of a local change, ignore it.
                    // https://stackoverflow.com/questions/50186413/is-firestore-onsnapshot-update-event-due-to-local-client-set
                    return;
                }

                if (!firstDataLoaded && result.metadata && result.metadata.fromCache && !result.exists) {
                    return;
                }

                clearTimeout(loadSafetyTimer);

                if (!firstDataLoaded) {
                    // Save name in server for sharing purposes.
                    // Note: Setting displayName serves two purposes, saving the
                    // name and actually creating the document for the semester
                    // if it doesn't exist yet. So set it even if it's null.
                    var initialDisplayName = (personalArea && personalArea.userDocData && personalArea.userDocData.username) ||
                        (personalArea && personalArea.getCurrentUsername()) ||
                        (firebase.auth().currentUser && firebase.auth().currentUser.email ? firebase.auth().currentUser.email.split('@')[0] : (firebase.auth().currentUser && firebase.auth().currentUser.displayName)) ||
                        'משתמש';
                    if (!result.exists || !result.data() || !result.data().displayName) {
                        doc.set({ displayName: initialDisplayName }, { merge: true }).catch(function () {});
                    }
                }

                var rawData = (result.exists && result.data()) ? result.data() : {};
                var session = savedSessionFromFirestoreData(rawData);
                var semesterCoursesKey = currentSemester + '_courses';
                var semesterCustomEventsKey = currentSemester + '_custom_events';

                // Clean up any legacy flat dot-notation keys for the current semester in Firestore
                // and migrate their values into the nested course/custom_events maps.
                if (result.exists) {
                    var semesterKeyPrefix = currentSemester + '_';
                    var legacyCleanupInput = {};
                    var hasLegacyDotKeys = false;
                    Object.keys(rawData).forEach(function (key) {
                        if (key.indexOf(semesterKeyPrefix) === 0 && key.indexOf('.') !== -1) {
                            legacyCleanupInput[key] = firebase.firestore.FieldValue.delete();
                            hasLegacyDotKeys = true;
                        }
                    });
                    if (hasLegacyDotKeys) {
                        (session[semesterCoursesKey] || []).forEach(function (course) {
                            var courseKey = currentSemester + '_' + course;
                            if (session[courseKey]) {
                                legacyCleanupInput[courseKey] = session[courseKey];
                            }
                        });
                        if (session[semesterCustomEventsKey]) {
                            legacyCleanupInput[semesterCustomEventsKey] = session[semesterCustomEventsKey];
                        }
                        doc.set(legacyCleanupInput, { merge: true }).catch(function () {});
                    }
                }

                // Safety guard against initial-load race conditions:
                // Only on initial load (!firstDataLoaded), if remote snapshot has never had courses initialized
                // or user already added courses to the UI while waiting for the first snapshot:
                if (!firstDataLoaded && (!result.exists || !session[semesterCoursesKey] || session[semesterCoursesKey].length === 0)) {
                    var localSession = savedSessionFromLocalStorage();
                    var currentCoursesInUI = courseButtonList.getCourseNumbers(true);

                    if (currentCoursesInUI && currentCoursesInUI.length > 0) {
                        // User already has courses on screen (e.g. added before snapshot or from fallback), don't wipe them!
                        session = (currentSavedSession && currentSavedSession[semesterCoursesKey] && currentSavedSession[semesterCoursesKey].length > 0) ?
                            currentSavedSession : (localSession || session);
                        if (session && session[semesterCoursesKey] && session[semesterCoursesKey].length > 0) {
                            doc.set(session, { merge: true }).catch(function () {});
                        }
                    } else if (localSession && localSession[semesterCoursesKey] && localSession[semesterCoursesKey].length > 0 &&
                               (!result.exists || !(semesterCoursesKey in rawData))) {
                        // Document doesn't exist in Firestore (or only has displayName), but localStorage has saved schedule - migrate it!
                        session = localSession;
                        doc.set(session, { merge: true }).catch(function () {});
                    }
                }

                syncSavedSessionToLocalStorage(session);

                var sessionChanged = !firstDataLoaded || !areSavedSessionsEqual(session, currentSavedSession);
                if (sessionChanged) {
                    setScheduleFromSavedSession(session, firstDataLoaded);
                }

                if (shouldEnableMetadataDiff()) {
                    var metadata = savedMetadataFromFirestoreData(rawData);
                    metadataDiff = metadata ? computeMetadataDiff(metadata) : null;
                    onMetadataDiffChange();
                } else {
                    metadataDiff = null;
                }

                currentSavedSession = session;

                if (!firstDataLoaded) {
                    onSavedSessionReset();
                    firstDataLoaded = true;
                    if (typeof onLoadedFunc === 'function') {
                        onLoadedFunc();
                    }
                } else if (sessionChanged) {
                    onSavedSessionChange();
                }
            }, function (error) {
                clearTimeout(loadSafetyTimer);
                if (typeof onLoadedFunc === 'function') {
                    onLoadedFunc();
                }
                console.warn('Error loading data from server:', error);
            });

            stopScheduleWatching = function () {
                clearTimeout(loadSafetyTimer);
                if (typeof unsub === 'function') {
                    unsub();
                }
            };
        } else {
            var onStorageEvent = function (e) {
                var prefix = currentSemester + '_';
                // Check if the line starts with a required prefix.
                // https://stackoverflow.com/a/4579228
                if (e.key.lastIndexOf(prefix, 0) === 0) {
                    var session = savedSessionFromLocalStorage();
                    setScheduleFromSavedSession(session, true);

                    if (shouldEnableMetadataDiff()) {
                        var metadata = savedMetadataFromLocalStorage();
                        metadataDiff = metadata ? computeMetadataDiff(metadata) : null;
                        onMetadataDiffChange();
                    } else {
                        metadataDiff = null;
                    }

                    currentSavedSession = session;
                    onSavedSessionChange();
                }
            };

            window.addEventListener('storage', onStorageEvent);

            stopScheduleWatching = function () {
                window.removeEventListener('storage', onStorageEvent);
            };

            var session = savedSessionFromLocalStorage();
            setScheduleFromSavedSession(session, false);

            if (shouldEnableMetadataDiff()) {
                var metadata = savedMetadataFromLocalStorage();
                metadataDiff = metadata ? computeMetadataDiff(metadata) : null;
                onMetadataDiffChange();
            } else {
                metadataDiff = null;
            }

            currentSavedSession = session;
            onSavedSessionReset();

            onLoadedFunc();
        }
    }

    function savedSessionFromLocalStorage() {
        var semesterCoursesKey = currentSemester + '_courses';
        var session = {};
        try {
            session[semesterCoursesKey] = JSON.parse(localStorage.getItem(semesterCoursesKey) || '[]');
            session[semesterCoursesKey].forEach(function (course) {
                var courseKey = currentSemester + '_' + course;
                session[courseKey] = JSON.parse(localStorage.getItem(courseKey) || '{}');
            });
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
            session[semesterCoursesKey] = [];
        }

        var semesterCustomEventsKey = currentSemester + '_custom_events';
        try {
            session[semesterCustomEventsKey] = JSON.parse(localStorage.getItem(semesterCustomEventsKey) || '{}');
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
            session[semesterCustomEventsKey] = {};
        }

        return session;
    }

    function savedMetadataFromLocalStorage() {
        var semesterCoursesKey = currentSemester + '_courses';
        var metadata = {};
        try {
            var courses = JSON.parse(localStorage.getItem(semesterCoursesKey) || '[]');
            courses.forEach(function (course) {
                var metadataCourseKey = currentSemester + '_metadata_' + course;
                var courseMetadataEncoded = localStorage.getItem(metadataCourseKey);
                if (courseMetadataEncoded) {
                    metadata[course] = JSON.parse(courseMetadataEncoded);
                }
            });

            // If there's at least one course but no metadata at all, that probably means that
            // the user built the schedule before the feature was introduced.
            // Return null to handle the case.
            if (courses.length > 0 && Object.keys(metadata).length === 0) {
                metadata = null;
            }
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        return metadata;
    }

    function syncSavedSessionToLocalStorage(session) {
        if (!session) {
            return;
        }
        var semesterCoursesKey = currentSemester + '_courses';
        var semesterCustomEventsKey = currentSemester + '_custom_events';
        try {
            var courses = session[semesterCoursesKey] || [];
            localStorage.setItem(semesterCoursesKey, JSON.stringify(courses));
            courses.forEach(function (course) {
                var courseKey = currentSemester + '_' + course;
                localStorage.setItem(courseKey, JSON.stringify(session[courseKey] || {}));
            });
            localStorage.setItem(semesterCustomEventsKey, JSON.stringify(session[semesterCustomEventsKey] || {}));
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }
    }

    function areSavedSessionsEqual(sessionA, sessionB) {
        if (!sessionA || !sessionB) {
            return false;
        }
        var semesterCoursesKey = currentSemester + '_courses';
        var coursesA = sessionA[semesterCoursesKey] || [];
        var coursesB = sessionB[semesterCoursesKey] || [];
        if (coursesA.length !== coursesB.length) {
            return false;
        }
        for (var i = 0; i < coursesA.length; i++) {
            if (coursesA[i] !== coursesB[i]) {
                return false;
            }
        }
        for (var j = 0; j < coursesA.length; j++) {
            var courseKey = currentSemester + '_' + coursesA[j];
            var lessonsA = sessionA[courseKey] || {};
            var lessonsB = sessionB[courseKey] || {};
            var keysA = Object.keys(lessonsA);
            var keysB = Object.keys(lessonsB);
            if (keysA.length !== keysB.length) {
                return false;
            }
            for (var k = 0; k < keysA.length; k++) {
                var lType = keysA[k];
                if (lessonsA[lType] !== lessonsB[lType]) {
                    return false;
                }
            }
        }
        var semesterCustomEventsKey = currentSemester + '_custom_events';
        var eventsA = sessionA[semesterCustomEventsKey] || {};
        var eventsB = sessionB[semesterCustomEventsKey] || {};
        var evKeysA = Object.keys(eventsA);
        var evKeysB = Object.keys(eventsB);
        if (evKeysA.length !== evKeysB.length) {
            return false;
        }
        for (var m = 0; m < evKeysA.length; m++) {
            var evId = evKeysA[m];
            var evA = eventsA[evId];
            var evB = eventsB[evId];
            if (!evA || !evB || evA.title !== evB.title || evA.start !== evB.start || evA.end !== evB.end) {
                return false;
            }
        }
        return true;
    }

    function savedSessionFromFirestoreData(data) {
        // Returns only the data relevant to the current semester from data.
        var semesterCoursesKey = currentSemester + '_courses';
        var session = {};
        session[semesterCoursesKey] = data[semesterCoursesKey] || [];
        session[semesterCoursesKey].forEach(function (course) {
            var courseKey = currentSemester + '_' + course;
            session[courseKey] = $.extend(true, {}, data[courseKey] || {});

            // Also check for flat keys with dot notation (e.g. "202601_00140003.הרצאה")
            // in case they were written by previous versions.
            // Nested map entries are newer and take precedence over legacy flat keys.
            var prefix = courseKey + '.';
            Object.keys(data).forEach(function (key) {
                if (key.indexOf(prefix) === 0) {
                    var lessonType = key.slice(prefix.length);
                    if (session[courseKey][lessonType] === undefined &&
                        data[key] !== undefined && data[key] !== null && typeof data[key] !== 'object') {
                        session[courseKey][lessonType] = data[key];
                    }
                }
            });
        });

        var semesterCustomEventsKey = currentSemester + '_custom_events';
        session[semesterCustomEventsKey] = $.extend(true, {}, data[semesterCustomEventsKey] || {});
        var customEventsPrefix = semesterCustomEventsKey + '.';
        Object.keys(data).forEach(function (key) {
            if (key.indexOf(customEventsPrefix) === 0) {
                var eventId = key.slice(customEventsPrefix.length);
                if (session[semesterCustomEventsKey][eventId] === undefined && data[key]) {
                    session[semesterCustomEventsKey][eventId] = data[key];
                }
            }
        });

        return session;
    }

    function savedMetadataFromFirestoreData(data) {
        var semesterCoursesKey = currentSemester + '_courses';
        var metadata = {};

        var courses = data[semesterCoursesKey] || [];
        courses.forEach(function (course) {
            var metadataCourseKey = currentSemester + '_metadata_' + course;
            if (data[metadataCourseKey]) {
                metadata[course] = data[metadataCourseKey];
            }
        });

        // If there's at least one course but no metadata at all, that probably means that
        // the user built the schedule before the feature was introduced.
        // Return null to handle the case.
        if (courses.length > 0 && Object.keys(metadata).length === 0) {
            metadata = null;
        }

        return metadata;
    }

    function restoreSavedSession(currentSession, sessionToRestore) {
        var newKeys = [], removeKeys = [];
        var newMetadataCourses = [];

        var semesterCoursesKey = currentSemester + '_courses';
        var currentCourses = currentSession[semesterCoursesKey];
        var newCourses = sessionToRestore[semesterCoursesKey];
        if (JSON.stringify(currentCourses) !== JSON.stringify(newCourses)) {
            newKeys.push(semesterCoursesKey);
        }

        currentCourses.forEach(function (course) {
            if (newCourses.indexOf(course) === -1) {
                var courseKey = currentSemester + '_' + course;
                removeKeys.push(courseKey);

                if (metadataDiff) {
                    var metadataCourseKey = currentSemester + '_metadata_' + course;
                    removeKeys.push(metadataCourseKey);
                }
            }
        });

        newCourses.forEach(function (course) {
            var courseKey = currentSemester + '_' + course;
            if (currentCourses.indexOf(course) === -1) {
                newKeys.push(courseKey);
                if (metadataDiff) {
                    newMetadataCourses.push(course);
                }
            } else {
                var currentLessons = currentSession[courseKey];
                var newLessons = sessionToRestore[courseKey];
                // Can be different even if object are equal due to key order,
                // but that's OK, we'll just override the same data.
                if (JSON.stringify(currentLessons) !== JSON.stringify(newLessons)) {
                    newKeys.push(courseKey);
                }
            }
        });

        var semesterCustomEventsKey = currentSemester + '_custom_events';
        var currentCustomEvents = currentSession[semesterCustomEventsKey];
        var newCustomEvents = sessionToRestore[semesterCustomEventsKey];
        // Can be different even if object are equal due to key order,
        // but that's OK, we'll just override the same data.
        if (JSON.stringify(currentCustomEvents) !== JSON.stringify(newCustomEvents)) {
            newKeys.push(semesterCustomEventsKey);
        }

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var input = {};

            removeKeys.forEach(function (key) {
                input[key] = firebase.firestore.FieldValue.delete();
                var oldRemovedMap = currentSession[key];
                if (oldRemovedMap && typeof oldRemovedMap === 'object' && !Array.isArray(oldRemovedMap)) {
                    Object.keys(oldRemovedMap).forEach(function (subKey) {
                        input[key + '.' + subKey] = firebase.firestore.FieldValue.delete();
                    });
                }
            });

            newKeys.forEach(function (key) {
                var targetVal = sessionToRestore[key];
                if (targetVal && typeof targetVal === 'object' && !Array.isArray(targetVal)) {
                    var mapWithDeletes = $.extend({}, targetVal);
                    var oldMap = currentSession[key] || {};
                    Object.keys(oldMap).forEach(function (subKey) {
                        if (mapWithDeletes[subKey] === undefined) {
                            mapWithDeletes[subKey] = firebase.firestore.FieldValue.delete();
                        }
                        input[key + '.' + subKey] = firebase.firestore.FieldValue.delete();
                    });
                    Object.keys(targetVal).forEach(function (subKey) {
                        input[key + '.' + subKey] = firebase.firestore.FieldValue.delete();
                    });
                    input[key] = mapWithDeletes;
                } else {
                    input[key] = targetVal;
                }
            });

            newMetadataCourses.forEach(function (course) {
                var metadataCourseKey = currentSemester + '_metadata_' + course;
                input[metadataCourseKey] = courseManager.getCourseData(course);
            });

            doc.set(input, { merge: true }).catch(function (err) {
                console.warn('Firestore restoreSavedSession failed:', err);
            });
        }
        try {
            removeKeys.forEach(function (key) {
                localStorage.removeItem(key);
            });

            newKeys.forEach(function (key) {
                localStorage.setItem(key, JSON.stringify(sessionToRestore[key]));
            });

            newMetadataCourses.forEach(function (course) {
                var metadataCourseKey = currentSemester + '_metadata_' + course;
                localStorage.setItem(metadataCourseKey, JSON.stringify(courseManager.getCourseData(course)));
            });
        } catch (e) {
            // localStorage is not available in IE/Edge when running from a local file.
        }

        setScheduleFromSavedSession(sessionToRestore);
    }

    function setScheduleFromSavedSession(session, restoreScrollPosition) {
        var scrollTop;
        if (restoreScrollPosition) {
            scrollTop = $(window).scrollTop(); // save scroll position
        }

        var semesterCoursesKey = currentSemester + '_courses';
        courseButtonList.clear();

        var schedule = {};

        var courses = session[semesterCoursesKey] || [];
        courses.forEach(function (course) {
            if (!schedule[course] && courseManager.doesExist(course)) {
                courseButtonList.addCourse(course);

                var courseKey = currentSemester + '_' + course;
                var lessons = session[courseKey] || {};
                schedule[course] = lessons;
            }
        });

        var semesterCustomEventsKey = currentSemester + '_custom_events';
        var customEvents = session[semesterCustomEventsKey] || {};

        courseCalendar.loadSavedSchedule(schedule, customEvents);
        updateGeneralInfoLine();
        courseExamInfo.renderCourses(courseButtonList.getCourseNumbers(true));
        currentSavedSession = session;
        recomputeCourseStudentCounts();

        if (restoreScrollPosition) {
            $(window).scrollTop(scrollTop); // restore scroll position
        }
    }

    function resetSchedule() {
        courseButtonList.clear();
        courseCalendar.removeAll();
        updateGeneralInfoLine();
        courseExamInfo.renderCourses([]);
        courseSelect.filterReset();
    }

    function onSavedSessionReset() {
        savedSessionForUndo = $.extend(true, {}, currentSavedSession); // make a deep copy

        $('#top-navbar-undo').addClass('d-none');
        $('#top-navbar-redo').addClass('d-none');
    }

    function onSavedSessionChange() {
        $('#top-navbar-undo').removeClass('d-none');
        $('#top-navbar-redo').addClass('d-none');
        recomputeCourseStudentCounts();
    }

    function makeUndo() {
        restoreSavedSession(currentSavedSession, savedSessionForUndo);

        savedSessionForRedo = currentSavedSession;
        currentSavedSession = $.extend(true, {}, savedSessionForUndo); // make a deep copy

        $('#top-navbar-undo').addClass('d-none');
        $('#top-navbar-redo').removeClass('d-none');
        recomputeCourseStudentCounts();
    }

    function makeRedo() {
        restoreSavedSession(currentSavedSession, savedSessionForRedo);

        currentSavedSession = savedSessionForRedo;
        savedSessionForRedo = null;

        $('#top-navbar-redo').addClass('d-none');
        $('#top-navbar-undo').removeClass('d-none');
        recomputeCourseStudentCounts();
    }

    function firestoreAuthenticatedUserDoc() {
        if (typeof firebase !== 'undefined' && firebase.auth().currentUser !== null) {
            return firestoreDb.collection('users').doc(firebase.auth().currentUser.uid).collection('semesters').doc(currentSemester);
        }
        return null;
    }

    function firestoreUserDoc(userId) {
        return firestoreDb.collection('users').doc(userId).collection('semesters').doc(currentSemester);
    }

    function firestoreDisplayNameDecode(displayName) {
        // For some reason, the ' symbol is encoded as &#39;.
        return displayName.replace('&#39;', '\'');
    }

    function shouldEnableMetadataDiff() {
        // Only enable the feature for last four semesters.
        // Only the last three are updated, and extra semester to give time to see the most recent changes.
        var lastFourSemesters = Object.keys(availableSemesters).sort().reverse().slice(0, 4);
        return lastFourSemesters.indexOf(currentSemester) !== -1;
    }

    function computeMetadataDiff(metadata) {
        var diff = {};

        Object.keys(metadata).forEach(function (course) {
            var courseMetadata = metadata[course];

            if (!courseManager.doesExist(course)) {
                diff[course] = {
                    exists: false,
                    general: courseMetadata.general
                };
                return;
            }

            var generalCourseDiff = computeCourseGeneralMetadataDiff(courseMetadata.general, courseManager.getGeneralInfo(course));
            var scheduleCourseDiff = computeCourseScheduleMetadataDiff(courseMetadata.schedule, courseManager.getSchedule(course));
            if (generalCourseDiff.length > 0 || scheduleCourseDiff.length > 0) {
                diff[course] = {
                    exists: true,
                    changes: generalCourseDiff.concat(scheduleCourseDiff)
                };
            }
        });

        return diff;
    }

    function computeCourseGeneralMetadataDiff(oldGeneral, newGeneral) {
        var keyOrder = [
            'פקולטה',
            'מסגרת לימודים',
            'שם מקצוע',
            'מספר מקצוע',
            'אתר הקורס', // old format
            'נקודות',
            'הרצאה', // old format
            'תרגיל', // old format
            'מעבדה', // old format
            'סמינר/פרויקט', // old format
            'סילבוס',
            'מקצועות קדם',
            'מקצועות צמודים',
            'מקצועות ללא זיכוי נוסף',
            'מקצועות ללא זיכוי נוסף (מכילים)',
            'מקצועות ללא זיכוי נוסף (מוכלים)',
            'מקצועות זהים', // old format
            'עבור לסמסטר', // old format
            'אחראים',
            'הערות',
            'מועד הבחינה', // old format
            'בוחן מועד א',
            'בוחן מועד ב',
            'בוחן מועד ג',
            'בוחן מועד ד',
            'בוחן מועד ה',
            'בוחן מועד ו',
            'מועד א',
            'מועד ב',
            'מועד ג',
            'מיקום' // old format
        ];
        var compareFunction = function (a, b) {
            var aIndex = (keyOrder.indexOf(a) + 1) || Number.MAX_VALUE;
            var bIndex = (keyOrder.indexOf(b) + 1) || Number.MAX_VALUE;
            if (aIndex !== bIndex) {
                return aIndex - bIndex;
            }

            return a.localeCompare(b);
        };

        var keyExclude = {
            'אתר הקורס': true,
            'עבור לסמסטר': true,
            'מיקום': true
        };

        var oldText = '';
        Object.keys(oldGeneral).sort(compareFunction).forEach(function (key) {
            if (!keyExclude[key] && oldGeneral[key] !== newGeneral[key] && oldGeneral[key]) {
                oldText += key + ': ' + oldGeneral[key] + '\n';
            }
        });

        var newText = '';
        Object.keys(newGeneral).sort(compareFunction).forEach(function (key) {
            if (!keyExclude[key] && newGeneral[key] !== oldGeneral[key] && newGeneral[key]) {
                newText += key + ': ' + newGeneral[key] + '\n';
            }
        });

        if (oldText === '' && newText === '') {
            return [];
        }

        return [{
            title: 'מידע כללי',
            old: oldText.trim(),
            new: newText.trim()
        }];
    }

    function computeCourseScheduleMetadataDiff(oldSchedule, newSchedule) {
        var diff = [];
        var scheduleGroups = {};

        var oldScheduleByGroups = scheduleToGroupOfTexts(oldSchedule);
        var newScheduleByGroups = scheduleToGroupOfTexts(newSchedule);

        Object.keys(scheduleGroups).sort().forEach(function (typeAndNumber) {
            if (oldScheduleByGroups[typeAndNumber] !== newScheduleByGroups[typeAndNumber]) {
                diff.push({
                    title: typeAndNumber,
                    old: (oldScheduleByGroups[typeAndNumber] || '').trim(),
                    new: (newScheduleByGroups[typeAndNumber] || '').trim()
                });
            }
        });

        return diff;

        function scheduleToGroupOfTexts(schedule) {
            var keyOrder = [
                'מרצה/מתרגל',
                'יום',
                'שעה',
                'בניין',
                'חדר'
            ];
            var compareFunction = function (a, b) {
                var aIndex = (keyOrder.indexOf(a) + 1) || Number.MAX_VALUE;
                var bIndex = (keyOrder.indexOf(b) + 1) || Number.MAX_VALUE;
                if (aIndex !== bIndex) {
                    return aIndex - bIndex;
                }

                return a.localeCompare(b);
            };

            var lessonsAdded = {};

            var scheduleByGroups = {};
            schedule.forEach(function (lesson) {
                if (lessonsAdded[lesson['מס.']] && lessonsAdded[lesson['מס.']] !== lesson['קבוצה']) {
                    return;
                }

                var lessonText = '';
                Object.keys(lesson).sort(compareFunction).forEach(function (key) {
                    if (key !== 'קבוצה' &&
                        key !== 'מס.' &&
                        key !== 'סוג' &&
                        lesson[key]) {
                        lessonText += key + ': ' + lesson[key] + '\n';
                    }
                });

                var typeAndNumber = courseManager.getLessonTypeAndNumber(lesson);
                if (!scheduleByGroups[typeAndNumber]) {
                    scheduleByGroups[typeAndNumber] = '';
                }

                scheduleByGroups[typeAndNumber] += lessonText + '\n';

                lessonsAdded[lesson['מס.']] = lesson['קבוצה'];
                scheduleGroups[typeAndNumber] = true;
            });

            return scheduleByGroups;
        }
    }

    function getPrettyMetadataDiff() {
        var result;

        if (metadataDiff) {
            result = $('<div class="course-metadata-diff-container"></div>');

            Object.keys(metadataDiff).sort().forEach(function (course) {
                var courseDiff = metadataDiff[course];
                var general, courseTitle;
                if (courseDiff.exists) {
                    general = courseManager.getGeneralInfo(course);
                    courseTitle = general['מספר מקצוע'] + ' - ' + general['שם מקצוע'];
                    result.append($('<h3>').text(courseTitle));

                    courseDiff.changes.forEach(function (diff) {
                        result.append($('<h5>').text(diff.title));

                        var jsDiff = JsDiff.diffWords(diff.old, diff.new);
                        jsDiff.forEach(function (part) {
                            var partElement = $('<span>').text(part.value);
                            if (part.added) {
                                partElement.addClass('course-metadata-diff-new');
                            } else if (part.removed) {
                                partElement.addClass('course-metadata-diff-old');
                            }

                            result.append(partElement);
                        });
                    });
                } else {
                    general = courseDiff.general;
                    courseTitle = general['מספר מקצוע'] + ' - ' + general['שם מקצוע'];
                    result.append($('<h3>').text(courseTitle)).append($('<span>').text('הקורס לא קיים יותר'));
                }
            });
        } else {
            result = $('<div>');

            var explanation = 'מעכשיו תוכלו להתעדכן בכל השינויים שקורים בקורסים שלכם דרך CheeseMate! ' +
                'לחצו על הכפתור <b>אשר שינויים</b>, ובכל פעם שיהיו שינויים באחד הקורסים שאתם רשומים אליו, אתם תראו אותם פה בחלון השינויים.';

            result.html(explanation);
        }

        return result;
    }

    function setMetadataToCurrent() {
        var deletedCourses = [];
        if (metadataDiff) {
            deletedCourses = Object.keys(metadataDiff).filter(function (course) {
                return !metadataDiff[course].exists;
            });
        }

        var semesterCoursesKey = currentSemester + '_courses';
        if (deletedCourses.length > 0) {
            currentSavedSession[semesterCoursesKey] = $(currentSavedSession[semesterCoursesKey]).not(deletedCourses).get();
        }

        deletedCourses.forEach(function (course) {
            var courseKey = currentSemester + '_' + course;
            delete currentSavedSession[courseKey];
        });

        var courseNumbers = courseButtonList.getCourseNumbers(true);

        var doc = firestoreAuthenticatedUserDoc();
        if (doc) {
            var input = {};

            courseNumbers.forEach(function (course) {
                var metadataCourseKey = currentSemester + '_metadata_' + course;
                var courseData = courseManager.getCourseData(course);
                input[metadataCourseKey] = courseData;
            });

            if (deletedCourses.length > 0) {
                input[semesterCoursesKey] = currentSavedSession[semesterCoursesKey];
            }

            deletedCourses.forEach(function (course) {
                var courseKey = currentSemester + '_' + course;
                input[courseKey] = firebase.firestore.FieldValue.delete();

                var metadataCourseKey = currentSemester + '_metadata_' + course;
                input[metadataCourseKey] = firebase.firestore.FieldValue.delete();
            });

            doc.set(input, { merge: true }).catch(function (err) {
                console.warn('Firestore setMetadataToCurrent failed:', err);
            });
        } else {
            try {
                courseNumbers.forEach(function (course) {
                    var metadataCourseKey = currentSemester + '_metadata_' + course;
                    var courseData = courseManager.getCourseData(course);
                    localStorage.setItem(metadataCourseKey, JSON.stringify(courseData));
                });

                if (deletedCourses.length > 0) {
                    localStorage.setItem(semesterCoursesKey, JSON.stringify(currentSavedSession[semesterCoursesKey]));
                }

                deletedCourses.forEach(function (course) {
                    var courseKey = currentSemester + '_' + course;
                    localStorage.removeItem(courseKey);

                    var metadataCourseKey = currentSemester + '_metadata_' + course;
                    localStorage.removeItem(metadataCourseKey);
                });
            } catch (e) {
                // localStorage is not available in IE/Edge when running from a local file.
            }
        }

        metadataDiff = {};
        onMetadataDiffChange();
    }

    function onMetadataDiffChange() {
        var badgeCount = 0;

        if (metadataDiff) {
            var diffCourses = Object.keys(metadataDiff);
            if (diffCourses.length > 0) {
                badgeCount = diffCourses.reduce(function (accumulator, course) {
                    var diff = metadataDiff[course];
                    return accumulator + (diff.exists ? diff.changes.length : 1);
                }, 0);
            }
        } else {
            // If !metadataDiff, that probably means that
            // the user built the schedule before the feature was introduced.
            badgeCount = 1;
        }

        if (badgeCount > 0) {
            $('#top-navbar-changes').removeClass('d-none').find('.unread-count-badge').text(badgeCount);
            $('#top-navbar .navbar-toggler .unread-count-badge').text(badgeCount).removeClass('d-none');
        } else {
            $('#top-navbar-changes').addClass('d-none');
            $('#top-navbar .navbar-toggler .unread-count-badge').addClass('d-none');
        }
    }

    // https://stackoverflow.com/a/30810322
    function copyToClipboard(text, onSuccess, onFailure) {
        if (!navigator.clipboard) {
            fallbackCopyTextToClipboard(text);
            return;
        }
        // eslint-disable-next-line compat/compat
        navigator.clipboard.writeText(text).then(function () {
            onSuccess();
        }, function (err) {
            onFailure();
        });

        function fallbackCopyTextToClipboard(text) {
            var textArea = document.createElement('textarea');
            textArea.value = text;
            document.body.appendChild(textArea);
            textArea.focus();
            textArea.select();

            var successful = false;
            try {
                successful = document.execCommand('copy');
            } catch (err) {
                // We tried...
            }

            document.body.removeChild(textArea);

            if (successful) {
                onSuccess();
            } else {
                onFailure();
            }
        }
    }

    function crawlersInfo() {
        var courseParameter = getParameterByName('course');
        var staffParameter = getParameterByName('staff');
        var roomParameter = getParameterByName('room');

        if (courseParameter === null && staffParameter === null && roomParameter === null) {
            return false;
        }

        var content = $('<div class="col-md-12"></div>');
        var title = semesterFriendlyName(currentSemester) + ' - CheeseMate';

        if (courseParameter !== null) {
            if (courseManager.doesExist(courseParameter)) {
                crawlersMakeCourseContent(content, courseParameter);
                title = courseManager.getTitle(courseParameter) + ' - ' + title;
            } else {
                crawlersMakeListHeader(content, 'course');
                crawlersMakeCourseListContent(content);
                title = 'קורסים - ' + title;
            }
        } else if (staffParameter !== null) {
            if (crawlersMakeStaffContent(content, staffParameter)) {
                title = staffParameter + ' - ' + title;
            } else {
                crawlersMakeListHeader(content, 'staff');
                crawlersMakeStaffListContent(content);
                title = 'סגל - ' + title;
            }
        } else { // if (roomParameter !== null)
            if (crawlersMakeRoomContent(content, roomParameter)) {
                title = roomParameter + ' - ' + title;
            } else {
                crawlersMakeListHeader(content, 'room');
                crawlersMakeRoomListContent(content);
                title = 'חדרים - ' + title;
            }
        }

        document.title = title;

        $('#content-container').html(content);

        $('#top-navbar-home').removeClass('d-none');
        $('#top-navbar-share').addClass('d-none');
        $('#top-navbar-export').addClass('d-none');
        $('#top-navbar-semester').addClass('d-none');
        $('#course-select').hide();

        $('#top-navbar-supported-content').removeClass('top-navbar-content-uninitialized');

        $('#footer-semester-name').text(semesterFriendlyName(currentSemester));
        $('#footer-semester').removeClass('d-none');

        // The filter form is indexed by Google even though it's hidden, so remove it.
        $('#filter-form').remove();

        $('#page-loader').hide();

        return true;
    }

    function crawlersMakeListHeader(content, currentList) {
        Object.keys(availableSemesters).sort().forEach(function (semester) {
            var text = semesterFriendlyName(semester);
            if (semester === currentSemester) {
                content.append($('<span>').text(text));
            } else {
                var url = '?semester=' + encodeURIComponent(semester) + '&course=all';
                content.append($('<a>').text(text).prop('href', url));
            }
            content.append('<br>');
        });

        content.append('<br>');

        var listToText = {
            'course': 'קורסים',
            'staff': 'סגל',
            'room': 'חדרים'
        };

        ['course', 'staff', 'room'].forEach(function (list) {
            var text = listToText[list];
            if (list === currentList) {
                content.append($('<span>').text(text));
            } else {
                var url = '?semester=' + encodeURIComponent(currentSemester) + '&' + encodeURIComponent(list) + '=all';
                content.append($('<a>').text(text).prop('href', url));
            }
            content.append('<br>');
        });

        content.append('<br>');
    }

    function crawlersMakeCourseContent(content, course) {
        var url = '?semester=' + encodeURIComponent(currentSemester) + '&course=all';
        content.append($('<a>').text('לרשימת הקורסים').prop('href', url));
        content.append('<br><br>');

        var description = courseManager.getDescription(course, {html: true, relatedCourseInfo: true, links: true});
        content.append($('<div>').html(description));

        var lessonsAdded = {};
        courseManager.getSchedule(course).forEach(function (lesson) {
            if (lessonsAdded[lesson['מס.']] && lessonsAdded[lesson['מס.']] !== lesson['קבוצה']) {
                return;
            }

            content.append('<br>');

            var typeAndNumber = courseManager.getLessonTypeAndNumber(lesson);
            content.append($('<div style="font-weight: bold;"></div>').text(typeAndNumber));

            if (lesson['מרצה/מתרגל']) {
                var staffContents = $('<div>').text('מרצה/מתרגל' + ': ');
                lesson['מרצה/מתרגל'].split('\n').forEach(function (name, i) {
                    if (i > 0) {
                        staffContents.append(', ');
                    }
                    var staffUrl = '?semester=' + encodeURIComponent(currentSemester) + '&staff=' + encodeURIComponent(name);
                    var staffLink = $('<a>').text(name).prop('href', staffUrl);
                    staffContents.append(staffLink);
                });
                content.append(staffContents);
            }

            if (lesson['יום']) {
                content.append($('<div>').text('יום' + ': ' + lesson['יום']));
            }

            if (lesson['שעה']) {
                content.append($('<div>').text('שעה' + ': ' + lesson['שעה']));
            }

            var roomUrl;
            var roomLink;
            if (lesson['בניין'] && lesson['חדר']) {
                content.append($('<div>').text('בניין' + ': ' + lesson['בניין']));
                roomUrl = '?semester=' + encodeURIComponent(currentSemester) + '&room=' + encodeURIComponent(lesson['בניין'] + ' ' + lesson['חדר']);
                roomLink = $('<a>').text(lesson['חדר']).prop('href', roomUrl);
                content.append($('<div>').text('חדר' + ': ').append(roomLink));
            } else if (lesson['בניין']) {
                roomUrl = '?semester=' + encodeURIComponent(currentSemester) + '&room=' + encodeURIComponent(lesson['בניין']);
                roomLink = $('<a>').text(lesson['בניין']).prop('href', roomUrl);
                content.append($('<div>').text('בניין' + ': ').append(roomLink));
            } else if (lesson['חדר']) {
                content.append($('<div>').text('חדר' + ': ' + lesson['חדר']));
            }

            lessonsAdded[lesson['מס.']] = lesson['קבוצה'];
        });
    }

    function crawlersMakeCourseListContent(content) {
        courseManager.getAllCourses().sort().forEach(function (cbCourse) {
            var title = courseManager.getTitle(cbCourse);
            var url = '?semester=' + encodeURIComponent(currentSemester) + '&course=' + encodeURIComponent(cbCourse);
            content.append($('<a>').text(title).prop('href', url));
            content.append('<br>');
        });
    }

    function crawlersMakeStaffContent(content, staff) {
        var schedule = [];
        courseManager.getAllCourses().forEach(function (course) {
            var lessonsAdded = {};
            courseManager.getSchedule(course).forEach(function (lesson) {
                if (lessonsAdded[lesson['מס.']] && lessonsAdded[lesson['מס.']] !== lesson['קבוצה']) {
                    return;
                }

                if (lesson['מרצה/מתרגל'] && lesson['מרצה/מתרגל'].split('\n').indexOf(staff) !== -1) {
                    var time = null;
                    if (lesson['יום']) {
                        if (lesson['שעה']) {
                            time = 'יום ' + lesson['יום'] + ' ' + lesson['שעה'];
                        } else {
                            time = 'יום ' + lesson['יום'];
                        }
                    }

                    schedule.push({course: course, time: time});
                }

                lessonsAdded[lesson['מס.']] = lesson['קבוצה'];
            });
        });

        if (schedule.length === 0) {
            return false;
        }

        var url = '?semester=' + encodeURIComponent(currentSemester) + '&staff=all';
        content.append($('<a>').text('לרשימת הסגל').prop('href', url));
        content.append('<br><br>');

        content.append($('<b>').text(staff));
        content.append('<br>');

        schedule.sort(function (a, b) {
            if (!a.time && !b.time) {
                return 0;
            } else if (!a.time) {
                return 1;
            } else if (!b.time) {
                return -1;
            } else {
                var dayMapping = {
                    'ראשון': 'א',
                    'שני': 'ב',
                    'שלישי': 'ג',
                    'רביעי': 'ד',
                    'חמישי': 'ה',
                    'שישי': 'ו',
                };

                var aTimeForCompare = a.time.replace(/^יום (\S+)/, function (match, p1) {
                    return dayMapping[p1] || p1;
                });
                var bTimeForCompare = b.time.replace(/^יום (\S+)/, function (match, p1) {
                    return dayMapping[p1] || p1;
                });

                return aTimeForCompare.localeCompare(bTimeForCompare, undefined, { numeric: true });
            }
        }).forEach(function (item) {
            if (item.time) {
                content.append($('<span>').text(item.time + ' - '));
            }

            var url = '?semester=' + encodeURIComponent(currentSemester) + '&course=' + encodeURIComponent(item.course);
            var courseTitle = courseManager.getTitle(item.course);
            content.append($('<a>').text(courseTitle).prop('href', url));
            content.append('<br>');
        });

        return true;
    }

    function crawlersMakeStaffListContent(content) {
        var staff = {};
        courseManager.getAllCourses().forEach(function (course) {
            courseManager.getSchedule(course).forEach(function (lesson) {
                if (lesson['מרצה/מתרגל']) {
                    lesson['מרצה/מתרגל'].split('\n').forEach(function (name) {
                        staff[name] = true;
                    });
                }
            });
        });

        Object.keys(staff).sort().forEach(function (name) {
            var url = '?semester=' + encodeURIComponent(currentSemester) + '&staff=' + encodeURIComponent(name);
            content.append($('<a>').text(name).prop('href', url));
            content.append('<br>');
        });
    }

    function crawlersMakeRoomContent(content, room) {
        var schedule = [];
        courseManager.getAllCourses().forEach(function (course) {
            var lessonsAdded = {};
            courseManager.getSchedule(course).forEach(function (lesson) {
                if (lessonsAdded[lesson['מס.']] && lessonsAdded[lesson['מס.']] !== lesson['קבוצה']) {
                    return;
                }

                var roomCompare = null;
                if (lesson['בניין']) {
                    if (lesson['חדר']) {
                        roomCompare = lesson['בניין'] + ' ' + lesson['חדר'];
                    } else {
                        roomCompare = lesson['בניין'];
                    }
                }

                if (roomCompare && room === roomCompare) {
                    var time = null;
                    if (lesson['יום']) {
                        if (lesson['שעה']) {
                            time = 'יום ' + lesson['יום'] + ' ' + lesson['שעה'];
                        } else {
                            time = 'יום ' + lesson['יום'];
                        }
                    }

                    schedule.push({course: course, time: time});
                }

                lessonsAdded[lesson['מס.']] = lesson['קבוצה'];
            });
        });

        if (schedule.length === 0) {
            return false;
        }

        var url = '?semester=' + encodeURIComponent(currentSemester) + '&room=all';
        content.append($('<a>').text('לרשימת החדרים').prop('href', url));
        content.append('<br><br>');

        content.append($('<b>').text(room));
        content.append('<br>');

        schedule.sort(function (a, b) {
            if (!a.time && !b.time) {
                return 0;
            } else if (!a.time) {
                return 1;
            } else if (!b.time) {
                return -1;
            } else {
                var dayMapping = {
                    'ראשון': 'א',
                    'שני': 'ב',
                    'שלישי': 'ג',
                    'רביעי': 'ד',
                    'חמישי': 'ה',
                    'שישי': 'ו',
                };

                var aTimeForCompare = a.time.replace(/^יום (\S+)/, function (match, p1) {
                    return dayMapping[p1] || p1;
                });
                var bTimeForCompare = b.time.replace(/^יום (\S+)/, function (match, p1) {
                    return dayMapping[p1] || p1;
                });

                return aTimeForCompare.localeCompare(bTimeForCompare, undefined, { numeric: true });
            }
        }).forEach(function (item) {
            if (item.time) {
                content.append($('<span>').text(item.time + ' - '));
            }

            var url = '?semester=' + encodeURIComponent(currentSemester) + '&course=' + encodeURIComponent(item.course);
            var courseTitle = courseManager.getTitle(item.course);
            content.append($('<a>').text(courseTitle).prop('href', url));
            content.append('<br>');
        });

        return true;
    }

    function crawlersMakeRoomListContent(content) {
        var rooms = {};
        courseManager.getAllCourses().forEach(function (course) {
            courseManager.getSchedule(course).forEach(function (lesson) {
                if (lesson['בניין']) {
                    if (lesson['חדר']) {
                        rooms[lesson['בניין'] + ' ' + lesson['חדר']] = true;
                    } else {
                        rooms[lesson['בניין']] = true;
                    }
                }
            });
        });

        Object.keys(rooms).sort().forEach(function (room) {
            var url = '?semester=' + encodeURIComponent(currentSemester) + '&room=' + encodeURIComponent(room);
            content.append($('<a>').text(room).prop('href', url));
            content.append('<br>');
        });
    }

    // https://stackoverflow.com/a/901144
    function getParameterByName(name, url) {
        if (!url) url = window.location.href;
        name = name.replace(/[[\]]/g, "\\$&");
        var regex = new RegExp("[?&]" + name + "(=([^&#]*)|&|#|$)"),
            results = regex.exec(url);
        if (!results) return null;
        if (!results[2]) return '';
        return decodeURIComponent(results[2].replace(/\+/g, " "));
    }

    // https://stackoverflow.com/a/19015262
    function getScrollBarWidth() {
        var $outer = $('<div>').css({visibility: 'hidden', width: 100, overflow: 'scroll'}).appendTo('body'),
            widthWithScroll = $('<div>').css({width: '100%'}).appendTo($outer).outerWidth();
        $outer.remove();
        return 100 - widthWithScroll;
    }
})();

// eslint-disable-next-line no-unused-vars
function showBootstrapDialogWithModelessButton(dialogName, options) {
    var newOptions = $.extend({}, options, {
        onshow: function (dialog) {
            var restoreButton = $('<div class="bootstrap-dialog-close-button" style="margin-right: auto;">' +
                '<button class="close d-none d-sm-inline-block">' +
                '<i class="far fa-window-restore" style="font-size: 18px;"></i>' +
                '</button>' +
                '</div>');

            dialog.getModalHeader().find('.bootstrap-dialog-close-button').before(restoreButton);

            restoreButton.click(function () {
                gtag('event', 'bootstrap-dialog-restore-' + dialogName);

                restoreButton.hide();

                $('body').removeClass('modal-open').css({
                    'padding-right': ''
                }).find('> .modal-backdrop').hide();

                var numOfModelessDialogs = $('body > .bootstrap-dialog.cheesefork-modeless-dialog').length;

                var thatDialogModal = dialog.getModal();
                thatDialogModal.removeClass('modal')
                    .addClass('cheesefork-modeless-dialog')
                    .css('z-index', 1000 + numOfModelessDialogs)
                    .click(function () {
                        var modelessDialogs = $('body > .bootstrap-dialog.cheesefork-modeless-dialog');
                        var prevZIndex = thatDialogModal.css('z-index');
                        if (prevZIndex < 1000 + modelessDialogs.length - 1) {
                            modelessDialogs.each(function () {
                                var iter = $(this);
                                if (iter.css('z-index') > prevZIndex) {
                                    iter.css('z-index', iter.css('z-index') - 1);
                                }
                            });

                            thatDialogModal.css('z-index', 1000 + modelessDialogs.length - 1);
                        }
                    });

                dialog.options.draggable = true;
                dialog.makeModalDraggable();
            });

            if (options.onshow) {
                options.onshow(dialog);
            }
        },
        onhidden: function (dialog) {
            var thatDialogModal = dialog.getModal();
            var modelessDialogs = $('body > .bootstrap-dialog.cheesefork-modeless-dialog');
            var prevZIndex = thatDialogModal.css('z-index');
            if (prevZIndex < 1000 + modelessDialogs.length - 1) {
                modelessDialogs.each(function () {
                    var iter = $(this);
                    if (iter.css('z-index') > prevZIndex) {
                        iter.css('z-index', iter.css('z-index') - 1);
                    }
                });
            }

            if (options.onhidden) {
                options.onhidden(dialog);
            }
        }
    });

    return BootstrapDialog.show(newOptions);
}
